from typing import Dict, Any
from .base import BaseCRMAdapter


class HubSpotAdapter(BaseCRMAdapter):
    """Adapter for HubSpot CRM"""

    name = "hubspot"
    display_name = "HubSpot CRM"
    supports_code_migration = False  # No server-side code

    OBJECT_MAPPINGS = {
        "Account": {"target": "company", "label": "Company"},
        "Contact": {"target": "contact", "label": "Contact"},
        "Lead": {
            "target": "contact",
            "label": "Contact",
            "notes": "Use lifecycle stage",
        },
        "Opportunity": {"target": "deal", "label": "Deal"},
        "Case": {"target": "ticket", "label": "Ticket"},
        "Task": {"target": "task", "label": "Task"},
        "Event": {"target": "meeting", "label": "Meeting"},
        "Campaign": {
            "target": "marketing_email",
            "label": "Marketing Email/Campaign",
        },
        "Product2": {"target": "product", "label": "Product"},
    }

    FIELD_TYPE_MAPPINGS = {
        "string": {"target": "text", "notes": "Single-line text"},
        "textarea": {"target": "textarea", "notes": "Multi-line text"},
        "picklist": {"target": "enumeration", "notes": "Dropdown select"},
        "multipicklist": {"target": "enumeration", "notes": "Multiple checkboxes"},
        "boolean": {"target": "booleancheckbox", "notes": "Checkbox"},
        "currency": {"target": "number", "notes": "Number with currency format"},
        "date": {"target": "date", "notes": "Date picker"},
        "datetime": {"target": "datetime", "notes": "Date and time"},
        "reference": {"target": "association", "notes": "Object association"},
        "email": {"target": "text", "notes": "Text with email validation"},
        "phone": {"target": "phonenumber", "notes": "Phone number"},
        "url": {"target": "text", "notes": "Text with URL validation"},
    }

    def get_object_mapping(self, sf_object: str) -> Dict[str, Any]:
        if sf_object in self.OBJECT_MAPPINGS:
            return self.OBJECT_MAPPINGS[sf_object]
        # Custom object
        clean_name = sf_object.replace("__c", "").replace("__mdt", "").lower()
        return {
            "target": f"custom_{clean_name}",
            "label": sf_object.replace("__c", "").replace("_", " "),
            "is_custom": True,
            "notes": "Requires HubSpot Enterprise for custom objects",
        }

    def get_field_type_mapping(self, sf_type: str) -> Dict[str, Any]:
        return self.FIELD_TYPE_MAPPINGS.get(
            sf_type, {"target": "text", "notes": "Default to text, review manually"}
        )

    def get_automation_approach(self, sf_component: Dict) -> str:
        comp_type = sf_component.get("type", "").lower()

        if "trigger" in comp_type or "class" in comp_type:
            return "HubSpot Workflow + Webhooks (no server-side code)"
        if "flow" in comp_type:
            return "HubSpot Workflow"
        if "validation" in comp_type:
            return "HubSpot Property Validation or Workflow"

        return "HubSpot Workflow"

    def get_system_prompt(self) -> str:
        return """## HubSpot CRM Migration

### Object Mappings
Account -> Company, Contact -> Contact, Lead -> Contact (lifecycle stage),
Opportunity -> Deal, Case -> Ticket, Task -> Task, Campaign -> Marketing Email

### Key Differences from Salesforce
- No server-side code (Apex -> Webhooks + external services)
- Leads and Contacts are merged (use lifecycle stages)
- Limited custom objects (Enterprise only)
- Workflows instead of Process Builder/Flows

### Automation
- Apex Trigger -> HubSpot Workflow + Webhook to external API
- Flow -> HubSpot Workflow
- Scheduled Job -> Scheduled Workflow
- Validation Rule -> Property validation or Workflow

### Important Notes
- HubSpot has no equivalent to Apex
- Complex logic requires external webhooks (Node.js, Python API)
- Custom objects require HubSpot Enterprise
"""
