from .base import BaseCRMAdapter
from .dynamics365 import Dynamics365Adapter
from .hubspot import HubSpotAdapter
from .zoho import ZohoAdapter

# Registry of all adapters
ADAPTER_REGISTRY: dict[str, BaseCRMAdapter] = {
    "dynamics365": Dynamics365Adapter(),
    "hubspot": HubSpotAdapter(),
    "zoho": ZohoAdapter(),
}


def get_adapter(crm_name: str) -> BaseCRMAdapter:
    """Get adapter by CRM name"""
    adapter = ADAPTER_REGISTRY.get(crm_name)
    if not adapter:
        raise ValueError(f"Unknown CRM: {crm_name}. Available: {list(ADAPTER_REGISTRY.keys())}")
    return adapter


def list_adapters() -> list[dict]:
    """List all available adapters"""
    return [
        {
            "name": adapter.name,
            "display_name": adapter.display_name,
            "supports_code": adapter.supports_code_migration,
        }
        for adapter in ADAPTER_REGISTRY.values()
    ]
