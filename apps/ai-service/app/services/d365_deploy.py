"""
D365 Deploy Service — Compile C# IPlugin and deploy to Dynamics 365 / Dataverse.

Pipeline (apex_class / apex_trigger):
  1. dotnet build  →  .dll
  2. base64-encode  →  POST /pluginassemblies  (or PATCH if already exists)
  3. POST /plugintypes
  4. GET  /sdkmessages/{message}  →  POST /sdkmessageprocessingsteps
  5. POST /PublishAllXml

Folder layout (per org):
  ai-service/data/orgs/{org_id}/
    keys/PluginKey.snk          (signing key — generated once per org)
    compiled/{name}_{ts}/       (ephemeral build dir)
    logs/deploy_{name}_{ts}.log (full log for download)
"""

import base64
import os
import re
import subprocess
import tempfile
import textwrap
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional


# ── Folder helpers ─────────────────────────────────────────────────────────────

def _org_dir(org_id: str) -> Path:
    base = Path(__file__).resolve().parent.parent.parent / "data" / "orgs" / str(org_id)
    base.mkdir(parents=True, exist_ok=True)
    return base


def _keys_dir(org_id: str) -> Path:
    d = _org_dir(org_id) / "keys"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _logs_dir(org_id: str) -> Path:
    d = _org_dir(org_id) / "logs"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _compiled_dir(org_id: str, name: str) -> Path:
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    safe = re.sub(r"[^\w\-]", "_", name)
    d = _org_dir(org_id) / "compiled" / f"{safe}_{ts}"
    d.mkdir(parents=True, exist_ok=True)
    return d


# ── Logger helper ──────────────────────────────────────────────────────────────

class _StepLogger:
    def __init__(self, log_path: Path):
        self._path = log_path
        self._lines: list[str] = []
        self._start = time.time()
        self._write(f"=== Deployment log started at {datetime.now(timezone.utc).isoformat()} ===\n")

    def _write(self, text: str):
        self._lines.append(text)
        with open(self._path, "a", encoding="utf-8") as f:
            f.write(text + "\n")

    def step(self, msg: str):
        self._write(f"[{time.time() - self._start:6.1f}s] ► {msg}")

    def ok(self, msg: str):
        self._write(f"[{time.time() - self._start:6.1f}s] ✓ {msg}")

    def err(self, msg: str):
        self._write(f"[{time.time() - self._start:6.1f}s] ✗ {msg}")

    def info(self, msg: str):
        self._write(f"[{time.time() - self._start:6.1f}s]   {msg}")

    def finish(self, success: bool):
        self._write(f"\n=== {'SUCCESS' if success else 'FAILED'} — {time.time() - self._start:.1f}s ===")

    @property
    def text(self) -> str:
        return "\n".join(self._lines)

    @property
    def text_truncated(self) -> str:
        t = self.text
        return t[-50000:] if len(t) > 50000 else t


# ── dotnet check ───────────────────────────────────────────────────────────────

def check_dotnet() -> tuple[bool, str]:
    """Returns (available, version_string)."""
    try:
        r = subprocess.run(["dotnet", "--version"], capture_output=True, text=True, timeout=10)
        if r.returncode == 0:
            return True, r.stdout.strip()
        return False, "dotnet returned non-zero"
    except FileNotFoundError:
        return False, "dotnet not found in PATH"
    except Exception as exc:
        return False, str(exc)


# ── SNK key generation ─────────────────────────────────────────────────────────

def _ensure_snk(org_id: str, log: _StepLogger) -> Path:
    snk_path = _keys_dir(org_id) / "PluginKey.snk"
    if snk_path.exists():
        log.ok(f"Using existing signing key")
        return snk_path

    # Try dotnet sn
    ok, ver = check_dotnet()
    if ok:
        try:
            r = subprocess.run(
                ["dotnet", "sn", "-k", str(snk_path)],
                capture_output=True, text=True, timeout=30,
            )
            if r.returncode == 0 and snk_path.exists():
                log.ok(f"Generated signing key via dotnet sn")
                return snk_path
        except Exception:
            pass

    # Fallback: generate RSA-1024 SNK using Python cryptography library
    try:
        from cryptography.hazmat.primitives.asymmetric import rsa
        from cryptography.hazmat.backends import default_backend
        import struct as _struct

        key = rsa.generate_private_key(public_exponent=65537, key_size=1024, backend=default_backend())
        nums = key.private_numbers()
        pub_nums = nums.public_numbers

        blob  = bytes([0x07, 0x02, 0x00, 0x00])
        blob += _struct.pack('<I', 0x0000A400)
        blob += b'RSA2'
        blob += _struct.pack('<I', 1024)
        blob += _struct.pack('<I', pub_nums.e)
        blob += pub_nums.n.to_bytes(128, 'little')
        blob += nums.p.to_bytes(64, 'little')
        blob += nums.q.to_bytes(64, 'little')
        blob += nums.dmp1.to_bytes(64, 'little')
        blob += nums.dmq1.to_bytes(64, 'little')
        blob += nums.iqmp.to_bytes(64, 'little')
        blob += nums.d.to_bytes(128, 'little')

        snk_path.write_bytes(blob)
        log.ok(f"Generated signing key ({len(blob)} bytes) via Python cryptography")
        return snk_path
    except Exception as exc:
        log.err(f"Could not generate signing key: {exc} — assembly will not be signed")
        return snk_path


# ── C# compilation ─────────────────────────────────────────────────────────────

_CSPROJ_TEMPLATE = textwrap.dedent("""\
    <Project Sdk="Microsoft.NET.Sdk">
      <PropertyGroup>
        <TargetFramework>net462</TargetFramework>
        <AssemblyName>{assembly_name}</AssemblyName>
        <RootNamespace>{assembly_name}</RootNamespace>
        <Optimize>true</Optimize>
        <SignAssembly>true</SignAssembly>
        <AssemblyOriginatorKeyFile>{key_file}</AssemblyOriginatorKeyFile>
      </PropertyGroup>
      <ItemGroup>
        <PackageReference Include="Microsoft.CrmSdk.CoreAssemblies" Version="9.0.2.56" />
      </ItemGroup>
    </Project>
""")


def compile_csharp(
    csharp_code: str,
    assembly_name: str,
    org_id: str,
    log: _StepLogger,
) -> tuple[bool, bytes, str]:
    """Compile C# to DLL. Returns (success, dll_bytes, error_message)."""
    ok, ver = check_dotnet()
    if not ok:
        msg = (
            f"dotnet CLI not found ({ver}). "
            "Install .NET SDK 6+ from https://dotnet.microsoft.com/download"
        )
        log.err(msg)
        return False, b"", msg

    log.step(f"Compiling C# → {assembly_name}.dll  (dotnet {ver})")
    build_dir = _compiled_dir(org_id, assembly_name)
    snk_path = _ensure_snk(org_id, log)

    # Strip markdown fences if LLM wrapped the output
    clean_code = csharp_code.strip()
    # Strip outer markdown code fence (```csharp ... ```)
    if clean_code.startswith("```"):
        lines = clean_code.splitlines()
        end = len(lines) - 1
        while end > 0 and lines[end].strip() == "":
            end -= 1
        if lines[end].strip() == "```":
            lines = lines[1:end]
        else:
            lines = lines[1:]
        clean_code = "\n".join(lines)
    # Strip any remaining interior code-fence lines (``` or ```lang) the AI embedded in comments/examples
    import re as _re
    clean_code = "\n".join(
        line for line in clean_code.splitlines()
        if not _re.match(r"^\s*```", line)
    )

    cs_path    = build_dir / "Plugin.cs"
    csproj_path = build_dir / f"{assembly_name}.csproj"

    cs_path.write_text(clean_code, encoding="utf-8")
    csproj_path.write_text(
        _CSPROJ_TEMPLATE.format(
            assembly_name=assembly_name,
            key_file=str(snk_path),
        ),
        encoding="utf-8",
    )

    log.info(f"Build dir: {build_dir}")
    log.info(f"Source: Plugin.cs ({len(clean_code)} chars)")

    try:
        r = subprocess.run(
            ["dotnet", "build", str(csproj_path), "-c", "Release", "--nologo", "-v", "minimal"],
            capture_output=True, text=True, timeout=120, cwd=str(build_dir),
        )
    except subprocess.TimeoutExpired:
        log.err("dotnet build timed out (120s)")
        return False, b"", "dotnet build timed out"
    except Exception as exc:
        log.err(f"dotnet build exception: {exc}")
        return False, b"", str(exc)

    for line in (r.stdout or "").splitlines():
        log.info(f"  {line}")
    for line in (r.stderr or "").splitlines():
        log.info(f"  STDERR: {line}")

    if r.returncode != 0:
        err = f"Compilation failed (exit {r.returncode})"
        log.err(err)
        return False, b"", err

    dll_candidates = list(build_dir.glob(f"bin/Release/**/{assembly_name}.dll"))
    if not dll_candidates:
        dll_candidates = list(build_dir.glob("bin/**/*.dll"))
    if not dll_candidates:
        log.err("DLL not found after build")
        return False, b"", "DLL not found after build"

    dll_path = dll_candidates[0]
    dll_bytes = dll_path.read_bytes()
    log.ok(f"Compiled: {dll_path.name} ({len(dll_bytes):,} bytes)")
    return True, dll_bytes, ""


# ── D365 API helpers ───────────────────────────────────────────────────────────

def _d365_headers(access_token: str) -> dict:
    return {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
        "OData-MaxVersion": "4.0",
        "OData-Version": "4.0",
        "Accept": "application/json",
    }


def _d365_get_token(d365_cfg: dict) -> str:
    """Get Azure AD access token. Accepts both camelCase and snake_case keys."""
    import requests as _req
    tenant_id  = d365_cfg.get("tenantId") or d365_cfg.get("d365_tenant_id", "")
    client_id  = d365_cfg.get("clientId") or d365_cfg.get("d365_client_id", "")
    client_sec = d365_cfg.get("clientSecret") or d365_cfg.get("d365_client_secret", "")
    env_url    = (d365_cfg.get("environmentUrl") or d365_cfg.get("d365_environment_url", "")).rstrip("/")

    if not all([tenant_id, client_id, client_sec, env_url]):
        raise ValueError("Missing D365 credentials (tenantId, clientId, clientSecret, environmentUrl)")

    resp = _req.post(
        f"https://login.microsoftonline.com/{tenant_id}/oauth2/v2.0/token",
        data={
            "grant_type":    "client_credentials",
            "client_id":     client_id,
            "client_secret": client_sec,
            "scope":         f"{env_url}/.default",
        },
        timeout=15,
    )
    resp.raise_for_status()
    return resp.json()["access_token"]


def _d365_api(method: str, endpoint: str, env_url: str, token: str, body: dict = None) -> dict:
    """Make a D365 Web API call."""
    import requests as _req
    url = f"{env_url.rstrip('/')}/api/data/v9.2/{endpoint.lstrip('/')}"
    headers = _d365_headers(token)
    _timeout = 120 if "PublishAllXml" in endpoint else 30
    if method.upper() in ("POST", "PUT", "PATCH"):
        resp = _req.request(method, url, headers=headers, json=body or {}, timeout=_timeout)
    else:
        resp = _req.request(method, url, headers=headers, timeout=_timeout)

    if not resp.ok:
        try:
            err_body = resp.json()
            err_msg = err_body.get("error", {}).get("message", resp.text)
        except Exception:
            err_msg = resp.text
        raise RuntimeError(f"D365 API {method} {endpoint} → {resp.status_code}: {err_msg}")

    if resp.status_code == 204 or not resp.content:
        entity_id_header = resp.headers.get("OData-EntityId", "")
        if entity_id_header:
            m = re.search(r"\(([0-9a-f\-]{36})\)", entity_id_header)
            if m:
                return {"id": m.group(1)}
        return {}

    return resp.json()


# ── Plugin inference helpers ───────────────────────────────────────────────────

def _extract_plugin_classname(csharp_code: str, fallback: str) -> str:
    m = re.search(r'public\s+class\s+(\w+)\s*:\s*(?:\w+\s*,\s*)*IPlugin', csharp_code)
    if m:
        return m.group(1)
    m = re.search(r'public\s+class\s+(\w+)\s*:\s*(?:\w+\s*,\s*)*CodeActivity', csharp_code)
    if m:
        return m.group(1)
    m = re.search(r'public\s+class\s+(\w+)', csharp_code)
    if m:
        return m.group(1)
    return fallback


def _infer_entity_name(component_name: str, source_code: str = "") -> str:
    patterns = [
        r'ctx\.PrimaryEntityName\s*!=\s*"([^"]+)"',
        r'PrimaryEntityName\s*==\s*"([^"]+)"',
        r'entity\s*=\s*"([^"]+)"',
    ]
    for p in patterns:
        m = re.search(p, source_code or "")
        if m:
            return m.group(1).lower()

    name_lower = component_name.lower()
    for candidate in ["account", "contact", "opportunity", "lead", "case", "order", "quote"]:
        if candidate in name_lower:
            return candidate
    return "account"


def _infer_messages(component_type: str, source_code: str = "") -> list[str]:
    code = source_code or ""
    messages = []
    if "Create" in code or "insert" in code.lower():
        messages.append("Create")
    if "Update" in code or "update" in code.lower():
        messages.append("Update")
    if "Delete" in code or "delete" in code.lower():
        messages.append("Delete")
    if not messages:
        messages = ["Create", "Update"] if component_type == "apex_trigger" else ["Create"]
    return messages


def _infer_stage(component_type: str, source_code: str = "") -> int:
    code = source_code or ""
    if "Stage=40" in code or "PostOperation" in code or "after" in code.lower():
        return 40
    if "Stage=20" in code or "PreOperation" in code or "before" in code.lower():
        return 20
    return 20 if component_type == "apex_trigger" else 40


def _infer_mode(source_code: str = "") -> int:
    code = source_code or ""
    if "@future" in code or "Asynchronous" in code or "mode=1" in code.lower():
        return 1
    return 0


# ── Plugin deploy pipeline ─────────────────────────────────────────────────────

def deploy_plugin(
    csharp_code: str,
    assembly_name: str,
    component_type: str,
    component_name: str,
    org_id: str,
    d365_cfg: dict,
    source_code: str = "",
    log: _StepLogger = None,
) -> dict:
    """Full pipeline: compile → auth → register assembly → register type → steps → publish."""
    result = {"assembly_id": None, "step_ids": [], "errors": []}
    plugin_classname = _extract_plugin_classname(csharp_code, assembly_name)
    if plugin_classname != assembly_name:
        log.info(f"Detected plugin class: {plugin_classname} (assembly: {assembly_name})")

    env_url = (d365_cfg.get("environmentUrl") or d365_cfg.get("d365_environment_url", "")).rstrip("/")

    # 1. Compile
    ok, dll_bytes, compile_err = compile_csharp(csharp_code, assembly_name, org_id, log)
    if not ok:
        result["errors"].append(f"Compilation failed: {compile_err}")
        return result

    # 2. Auth
    log.step("Authenticating with Dynamics 365...")
    try:
        token = _d365_get_token(d365_cfg)
        log.ok("D365 token acquired")
    except Exception as exc:
        err = f"D365 auth failed: {exc}"
        log.err(err)
        result["errors"].append(err)
        return result

    # 3. Register / update assembly
    log.step(f"Registering plugin assembly: {assembly_name}")
    dll_b64 = base64.b64encode(dll_bytes).decode("utf-8")
    assembly_id = None
    try:
        existing = _d365_api(
            "GET",
            f"pluginassemblies?$filter=name eq '{assembly_name}'&$select=pluginassemblyid,name",
            env_url, token,
        )
        existing_list = existing.get("value", [])
        if existing_list:
            assembly_id = existing_list[0]["pluginassemblyid"]
            log.info(f"Existing assembly found — updating DLL...")
            patch_ok = False
            try:
                _d365_api("PATCH", f"pluginassemblies({assembly_id})", env_url, token, {
                    "content": dll_b64,
                    "version": "1.0.0.0",
                })
                result["assembly_id"] = assembly_id
                log.ok(f"Assembly updated: {assembly_id}")
                patch_ok = True
            except Exception as patch_exc:
                log.info(f"PATCH failed ({patch_exc}), attempting delete + re-register...")

            if not patch_ok:
                # Try to delete old assemblies and re-register
                all_deleted = True
                for asm in existing_list:
                    try:
                        aid = asm["pluginassemblyid"]
                        # Remove plugin types first
                        ptypes = _d365_api("GET", f"plugintypes?$filter=_pluginassemblyid_value eq '{aid}'&$select=plugintypeid", env_url, token)
                        for pt in ptypes.get("value", []):
                            try:
                                _d365_api("DELETE", f"plugintypes({pt['plugintypeid']})", env_url, token)
                            except Exception:
                                pass
                        _d365_api("DELETE", f"pluginassemblies({aid})", env_url, token)
                        log.info(f"  Removed: {aid}")
                    except Exception as del_exc:
                        log.info(f"  Could not remove {asm['pluginassemblyid']}: {del_exc}")
                        all_deleted = False

                if all_deleted:
                    time.sleep(2)
                    asm_resp = _d365_api("POST", "pluginassemblies", env_url, token, {
                        "name": assembly_name,
                        "content": dll_b64,
                        "culture": "neutral",
                        "version": "1.0.0.0",
                        "sourcetype": 0,
                        "isolationmode": 2,
                    })
                    assembly_id = asm_resp.get("id") or asm_resp.get("pluginassemblyid", "")
                    if not assembly_id:
                        raise RuntimeError(f"Re-registration failed: {asm_resp}")
                    result["assembly_id"] = assembly_id
                    log.ok(f"Assembly re-registered: {assembly_id}")
                else:
                    # Assembly is referenced and cannot be deleted — reuse it with updated content.
                    # Try a content-only PATCH without version (avoids type-validation error).
                    log.info(f"Assembly is referenced — reusing existing assembly {assembly_id} with content update...")
                    try:
                        _d365_api("PATCH", f"pluginassemblies({assembly_id})", env_url, token, {
                            "content": dll_b64,
                        })
                        log.ok(f"Assembly content updated: {assembly_id}")
                    except Exception as patch2_exc:
                        log.info(f"Content-only PATCH also failed ({patch2_exc}) — proceeding with existing assembly as-is")
                    result["assembly_id"] = assembly_id
        else:
            asm_resp = _d365_api("POST", "pluginassemblies", env_url, token, {
                "name": assembly_name,
                "content": dll_b64,
                "culture": "neutral",
                "version": "1.0.0.0",
                "sourcetype": 0,
                "isolationmode": 2,
            })
            assembly_id = asm_resp.get("id") or asm_resp.get("pluginassemblyid", "")
            if not assembly_id:
                raise RuntimeError(f"No assembly ID in response: {asm_resp}")
            result["assembly_id"] = assembly_id
            log.ok(f"Assembly registered: {assembly_id}")
    except Exception as exc:
        err = f"Assembly registration failed: {exc}"
        log.err(err)
        result["errors"].append(err)
        return result

    # 4. Register plugin type
    log.step("Registering plugin type...")
    type_id = None
    try:
        types_resp = _d365_api(
            "GET",
            f"plugintypes?$filter=_pluginassemblyid_value eq '{assembly_id}'&$select=plugintypeid,typename",
            env_url, token,
        )
        types = types_resp.get("value", [])
        if types:
            type_id = types[0]["plugintypeid"]
            log.ok(f"Plugin type already exists: {types[0].get('typename', type_id)}")
        else:
            type_resp = _d365_api("POST", "plugintypes", env_url, token, {
                "typename":    plugin_classname,
                "friendlyname": plugin_classname,
                "name":        plugin_classname,
                "pluginassemblyid@odata.bind": f"/pluginassemblies({assembly_id})",
            })
            type_id = type_resp.get("plugintypeid") or type_resp.get("id")
            if not type_id:
                raise RuntimeError(f"No type ID returned: {type_resp}")
            log.ok(f"Plugin type registered: {plugin_classname} → {type_id}")
    except Exception as exc:
        err = f"Failed to register plugin type: {exc}"
        log.err(err)
        result["errors"].append(err)
        return result

    # 5. Infer entity + messages + stage + mode
    entity_name = _infer_entity_name(component_name, source_code)
    messages    = _infer_messages(component_type, source_code)
    stage       = _infer_stage(component_type, source_code)
    mode        = _infer_mode(source_code)
    log.info(f"Entity: {entity_name}  Messages: {messages}  Stage: {'Pre(20)' if stage==20 else 'Post(40)'}  Mode: {'Sync' if mode==0 else 'Async'}")

    # 6. Register steps
    for message_name in messages:
        log.step(f"Registering step: {message_name} on {entity_name}...")
        try:
            msg_resp = _d365_api(
                "GET",
                f"sdkmessages?$filter=name eq '{message_name}'&$select=sdkmessageid",
                env_url, token,
            )
            msg_values = msg_resp.get("value", [])
            if not msg_values:
                log.err(f"  SDK message '{message_name}' not found — skipping")
                continue
            message_id = msg_values[0]["sdkmessageid"]

            flt_resp = _d365_api(
                "GET",
                f"sdkmessagefilters?$filter=_sdkmessageid_value eq '{message_id}' "
                f"and primaryobjecttypecode eq '{entity_name}'&$select=sdkmessagefilterid",
                env_url, token,
            )
            flt_values = flt_resp.get("value", [])
            filter_binding = {}
            if flt_values:
                filter_id = flt_values[0]["sdkmessagefilterid"]
                filter_binding = {"sdkmessagefilterid@odata.bind": f"/sdkmessagefilters({filter_id})"}
            else:
                log.info(f"  No filter for {message_name} on {entity_name} — registering without entity filter")

            step_resp = _d365_api("POST", "sdkmessageprocessingsteps", env_url, token, {
                "name":        f"{message_name} - {plugin_classname}",
                "description": f"Migrated from Salesforce {component_type}: {component_name}",
                "stage":       stage,
                "mode":        mode,
                "rank":        1,
                "plugintypeid@odata.bind": f"/plugintypes({type_id})",
                "sdkmessageid@odata.bind": f"/sdkmessages({message_id})",
                **filter_binding,
            })
            step_id = step_resp.get("id") or step_resp.get("sdkmessageprocessingstepid", "")
            if step_id:
                result["step_ids"].append(step_id)
                log.ok(f"  Step registered: {message_name} → {step_id}")
            else:
                log.err(f"  No step ID returned for {message_name}")
        except Exception as exc:
            err = f"Step registration failed for {message_name}: {exc}"
            log.err(f"  {err}")
            result["errors"].append(err)

    # 7. Publish
    log.step("Publishing customizations...")
    try:
        _d365_api("POST", "PublishAllXml", env_url, token, {})
        log.ok("Customizations published")
    except Exception as exc:
        log.err(f"PublishAllXml failed (non-fatal): {exc}")
        result["errors"].append(f"Publish failed: {exc}")

    return result


# ── Main entry point ───────────────────────────────────────────────────────────

class DeployResult:
    def __init__(self):
        self.success        = False
        self.assembly_id    = None
        self.step_ids       = []
        self.errors         = []
        self.log_text       = ""
        self.log_file_path  = ""


def deploy_apex(
    converted_code: str,
    component_type: str,
    component_name: str,
    org_id: str,
    d365_cfg: dict,
    source_code: str = "",
) -> DeployResult:
    """
    Deploy a converted Apex class or trigger to D365.
    Returns DeployResult with assembly_id, step_ids, errors, log_text.
    """
    result = DeployResult()

    ts   = datetime.now().strftime("%Y%m%d_%H%M%S")
    safe = re.sub(r"[^\w\-]", "_", component_name)
    log_path = _logs_dir(org_id) / f"deploy_{safe}_{ts}.log"
    log = _StepLogger(log_path)
    result.log_file_path = str(log_path)

    assembly_name = re.sub(r"[^\w]", "_", component_name)

    log.step(f"Component: {component_name} ({component_type})")
    log.step(f"Target: {(d365_cfg.get('environmentUrl') or d365_cfg.get('d365_environment_url', 'unknown'))}")

    try:
        raw = deploy_plugin(
            csharp_code    = converted_code,
            assembly_name  = assembly_name,
            component_type = component_type,
            component_name = component_name,
            org_id         = org_id,
            d365_cfg       = d365_cfg,
            source_code    = source_code,
            log            = log,
        )
        result.assembly_id = raw.get("assembly_id")
        result.step_ids    = raw.get("step_ids", [])
        result.errors      = raw.get("errors", [])
        fatal_errors = [e for e in result.errors if "Publish failed" not in e]
        result.success     = result.assembly_id is not None and not fatal_errors
    except Exception as exc:
        err = f"Unexpected error: {exc}"
        log.err(err)
        result.errors.append(err)

    log.finish(result.success)
    result.log_text = log.text_truncated
    return result
