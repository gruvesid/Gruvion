"""
Deploy Routes — Compile + deploy Apex/Trigger C# plugins to Dynamics 365.

Endpoints:
  POST /deploy/plugin        Compile C# and deploy to D365
  GET  /deploy/dotnet-status Check whether dotnet CLI is available
"""

from fastapi import APIRouter
from pydantic import BaseModel
from typing import Optional

from app.services.d365_deploy import deploy_apex, check_dotnet

router = APIRouter()


class DeployPluginRequest(BaseModel):
    org_id: str
    component_name: str
    component_type: str          # "apex_class" or "apex_trigger"
    converted_code: str          # The C# IPlugin code
    source_code: Optional[str] = ""
    d365_cfg: dict               # {tenantId, clientId, clientSecret, environmentUrl}


@router.post("/deploy/plugin")
async def deploy_plugin_endpoint(req: DeployPluginRequest):
    """
    Compile converted C# code to DLL and register as D365 plugin.
    Returns {success, assemblyId, stepIds, errors, logText}.
    """
    if req.component_type not in ("apex_class", "apex_trigger"):
        return {
            "success": False,
            "errors": [f"Unsupported component type: {req.component_type}. Expected apex_class or apex_trigger."],
        }

    ok, ver = check_dotnet()
    if not ok:
        return {
            "success": False,
            "errors": [f"dotnet CLI not available: {ver}. Install .NET SDK 6+ to enable C# compilation."],
            "dotnetAvailable": False,
        }

    result = deploy_apex(
        converted_code = req.converted_code,
        component_type = req.component_type,
        component_name = req.component_name,
        org_id         = req.org_id,
        d365_cfg       = req.d365_cfg,
        source_code    = req.source_code or "",
    )

    return {
        "success":     result.success,
        "assemblyId":  result.assembly_id,
        "stepIds":     result.step_ids,
        "errors":      result.errors,
        "logText":     result.log_text,
        "logFilePath": result.log_file_path,
    }


@router.get("/deploy/dotnet-status")
async def dotnet_status():
    """Check whether dotnet CLI is available for C# compilation."""
    ok, version = check_dotnet()
    return {"available": ok, "version": version}
