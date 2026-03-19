"""
Fabric SQL routes — field mapping fetch and debug endpoints.

Tables used:
  raw.sf_to_dv_column_mapping   — column-level SF → D365 mapping
  raw.sf_to_dv_picklist_mapping — picklist option labels & codes
"""
import time
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from datetime import datetime, timezone
import logging

logger = logging.getLogger(__name__)

router = APIRouter()

PICKLIST_TYPES = {"picklist", "optionset", "multipicklist", "multioptionset"}
MAX_RETRIES = 3
RETRY_DELAY = 5  # seconds


class FabricFetchRequest(BaseModel):
    tenantId: str
    servicePrincipalId: str
    servicePrincipalSecret: str
    sqlEndpoint: str
    databaseName: str


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _build_conn_str(req: FabricFetchRequest) -> str:
    """Build ODBC connection string for Azure AD Service Principal auth."""
    endpoint = req.sqlEndpoint.strip().rstrip("/")
    server_part = endpoint.split(",")[0].split(":")[0] if ("," in endpoint or ":1433" in endpoint) else endpoint
    return (
        "Driver={ODBC Driver 18 for SQL Server};"
        f"Server={server_part},1433;"
        f"Database={req.databaseName};"
        "Authentication=ActiveDirectoryServicePrincipal;"
        f"UID={req.servicePrincipalId};"
        f"PWD={req.servicePrincipalSecret};"
        "Encrypt=yes;TrustServerCertificate=no;"
        "Connection Timeout=30;"
    )


def _get_driver() -> Optional[str]:
    try:
        import pyodbc  # type: ignore
        for candidate in ["ODBC Driver 18 for SQL Server", "ODBC Driver 17 for SQL Server"]:
            if candidate in pyodbc.drivers():
                return candidate
    except ImportError:
        pass
    return None


def _fetch_with_retry(conn_str: str, sql: str) -> List[Dict[str, Any]]:
    """Run sql and return rows as list-of-dicts, retrying on OneLake staleness errors."""
    import pyodbc  # type: ignore
    last_exc: Exception = RuntimeError("No attempts made")
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            conn = pyodbc.connect(conn_str, timeout=30)
            cursor = conn.cursor()
            cursor.execute(sql)
            cols = [c[0] for c in cursor.description]
            rows = [dict(zip(cols, row)) for row in cursor.fetchall()]
            conn.close()
            return rows
        except Exception as exc:
            last_exc = exc
            msg = str(exc).lower()
            if "underlying location does not exist" in msg or "onelake" in msg:
                if attempt < MAX_RETRIES:
                    logger.warning(f"[fabric] OneLake staleness error (attempt {attempt}), retrying in {RETRY_DELAY}s...")
                    time.sleep(RETRY_DELAY)
                    continue
            raise
    raise last_exc


# ---------------------------------------------------------------------------
# Debug endpoint
# ---------------------------------------------------------------------------

@router.post("/debug-schema")
async def debug_schema(req: FabricFetchRequest) -> Dict[str, Any]:
    """
    Connect to Fabric SQL and return raw table/column info from the raw schema.
    Use this to diagnose column name mismatches when fields return as empty.
    """
    try:
        import pyodbc  # type: ignore
    except ImportError:
        raise HTTPException(status_code=500, detail="pyodbc not installed")

    conn_str = _build_conn_str(req)
    try:
        conn = pyodbc.connect(conn_str, timeout=30)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Connection failed: {str(e)}")

    result: Dict[str, Any] = {"tables": {}}
    try:
        cursor = conn.cursor()
        try:
            cursor.execute(
                "SELECT TABLE_SCHEMA, TABLE_NAME FROM INFORMATION_SCHEMA.TABLES "
                "WHERE TABLE_SCHEMA IN ('raw','dbo') ORDER BY TABLE_SCHEMA, TABLE_NAME"
            )
            table_list = [(r[0], r[1]) for r in cursor.fetchall()]
        except Exception:
            table_list = []

        for schema, tname in table_list:
            try:
                c2 = conn.cursor()
                c2.execute(f"SELECT TOP 3 * FROM [{schema}].[{tname}]")
                cols = [d[0] for d in c2.description]
                sample = []
                for row in c2.fetchall():
                    sample.append({cols[i]: str(row[i]) if row[i] is not None else None for i in range(len(cols))})
                result["tables"][f"{schema}.{tname}"] = {"columns": cols, "sample_rows": sample}
            except Exception as e2:
                result["tables"][f"{schema}.{tname}"] = {"error": str(e2)}

        return result
    finally:
        try:
            conn.close()
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Main fetch endpoint
# ---------------------------------------------------------------------------

@router.post("/fetch-field-mapping")
async def fetch_field_mapping(req: FabricFetchRequest) -> Dict[str, Any]:
    """
    Connect to Microsoft Fabric SQL endpoint and fetch field mapping.

    Queries:
      1. raw.sf_to_dv_column_mapping   — column-level SF → D365 mapping
      2. raw.sf_to_dv_picklist_mapping — picklist option labels & codes

    Returns: { _fetched_at, _total_objects, _total_fields, objects }
    """
    try:
        import pyodbc  # type: ignore
    except ImportError:
        raise HTTPException(
            status_code=500,
            detail="pyodbc is not installed. Run: pip install pyodbc"
        )

    driver = _get_driver()
    if not driver:
        raise HTTPException(
            status_code=500,
            detail="No ODBC driver found. Install 'ODBC Driver 18 for SQL Server'."
        )

    conn_str = _build_conn_str(req)
    logger.info(f"[fabric] Connecting → server={req.sqlEndpoint} db={req.databaseName}")

    try:
        # ── 1. Fetch column mapping ────────────────────────────────────────
        col_rows = _fetch_with_retry(
            conn_str,
            "SELECT * FROM raw.sf_to_dv_column_mapping ORDER BY Salesforce_Object, Salesforce_Column",
        )
        logger.info(f"[fabric] sf_to_dv_column_mapping: {len(col_rows)} rows")
        if col_rows:
            logger.info(f"[fabric] Columns: {list(col_rows[0].keys())}")

        # ── 2. Fetch picklist mapping ──────────────────────────────────────
        pick_rows: List[Dict[str, Any]] = []
        try:
            pick_rows = _fetch_with_retry(
                conn_str,
                "SELECT SF_Object, Dynamics_Object, SF_Field, D365_Field, SF_picklist, DY_picklist "
                "FROM raw.sf_to_dv_picklist_mapping "
                "ORDER BY SF_Object, D365_Field, DY_picklist",
            )
            logger.info(f"[fabric] sf_to_dv_picklist_mapping: {len(pick_rows)} rows")
        except Exception as pe:
            logger.warning(f"[fabric] Could not fetch picklist mapping (non-fatal): {pe}")

        # ── 3. Build picklist lookup ───────────────────────────────────────
        # Key: (sf_object.lower(), sf_field.lower())
        picklist_lookup: Dict[tuple, List[Dict[str, Any]]] = {}
        for r in pick_rows:
            sf_obj_key     = str(r.get("SF_Object")  or "").lower()
            sf_field_key   = str(r.get("SF_Field")   or "").lower()
            d365_field_key = str(r.get("D365_Field") or "").lower()

            raw_val = r.get("DY_picklist")
            try:
                val: Any = int(raw_val) if raw_val is not None else None
            except (ValueError, TypeError):
                val = raw_val

            entry = {
                "label":      str(r.get("SF_picklist") or "").strip(),
                "value":      val,
                "d365_field": r.get("D365_Field") or "",
            }

            key_sf = (sf_obj_key, sf_field_key)
            picklist_lookup.setdefault(key_sf, []).append(entry)

            if d365_field_key and d365_field_key != sf_field_key:
                key_d365 = (sf_obj_key, d365_field_key)
                picklist_lookup.setdefault(key_d365, []).append(entry)

        # ── 4. Group column rows by Salesforce_Object ──────────────────────
        objects: Dict[str, Any] = {}
        for r in col_rows:
            sf_obj = str(r.get("Salesforce_Object") or "").strip()
            if not sf_obj:
                continue

            if sf_obj not in objects:
                objects[sf_obj] = {
                    "UID":             r.get("UID") or "",
                    "Dynamics_Object": str(
                        r.get("Dataverse_Object") or r.get("Dataverse_Table") or ""
                    ).strip(),
                    "fields": [],
                }

            dv_type  = str(r.get("Dataverse_Data_Type") or "").lower().strip()
            sf_col   = str(r.get("Salesforce_Column")   or "").strip()
            d365_col = str(r.get("Dataverse_Column")    or "").strip()

            display_name = str(r.get("Dataverse_Display_Name") or "").strip()
            field_entry: Dict[str, Any] = {
                # Keys expected by the frontend table component
                "Salesforce_Field_Label": display_name or sf_col,
                "Salesforce_API_Name":    sf_col,
                "Salesforce_Data_Type":   str(r.get("Salesforce_Data_Type") or "").strip(),
                "Dynamics_Field_Name":    display_name,
                "Dynamics_API_Name":      d365_col,
                "Dynamics_Data_Type":     str(r.get("Dataverse_Data_Type") or "").strip(),
                # Extra fields for internal use / download JSON
                "Dataverse_Schema":       str(r.get("Dataverse_Schema") or "").strip(),
                "Dataverse_Object":       str(r.get("Dataverse_Object") or "").strip(),
            }

            # Enrich picklist/optionset fields with options
            if dv_type in PICKLIST_TYPES:
                options = (
                    picklist_lookup.get((sf_obj.lower(), sf_col.lower())) or
                    picklist_lookup.get((sf_obj.lower(), d365_col.lower())) or
                    []
                )
                seen: set = set()
                unique_options: List[Dict[str, Any]] = []
                for opt in options:
                    k = (opt.get("label"), opt.get("value"))
                    if k not in seen:
                        seen.add(k)
                        unique_options.append(opt)
                if unique_options:
                    field_entry["options"] = unique_options

            objects[sf_obj]["fields"].append(field_entry)

        total_fields = sum(len(v["fields"]) for v in objects.values())
        logger.info(f"[fabric] Completed: {len(objects)} objects, {total_fields} fields")

        return {
            "_fetched_at":    datetime.now(timezone.utc).isoformat(),
            "_total_objects": len(objects),
            "_total_fields":  total_fields,
            "objects":        objects,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[fabric] fetch-field-mapping error: {e}")
        raise HTTPException(status_code=500, detail=f"Field mapping fetch failed: {str(e)}")
