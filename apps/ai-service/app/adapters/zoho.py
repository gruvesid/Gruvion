from typing import Dict, Any
from .base import BaseCRMAdapter


class ZohoAdapter(BaseCRMAdapter):
    """Adapter for Zoho CRM"""

    name = "zoho"
    display_name = "Zoho CRM"
    supports_code_migration = True  # Deluge scripting

    OBJECT_MAPPINGS = {
        "Account": {"target": "Accounts", "label": "Account"},
        "Contact": {"target": "Contacts", "label": "Contact"},
        "Lead": {"target": "Leads", "label": "Lead"},
        "Opportunity": {"target": "Deals", "label": "Deal"},
        "Case": {"target": "Cases", "label": "Case"},
        "Task": {"target": "Tasks", "label": "Task"},
        "Event": {"target": "Events", "label": "Event"},
        "Campaign": {"target": "Campaigns", "label": "Campaign"},
        "Product2": {"target": "Products", "label": "Product"},
    }

    FIELD_TYPE_MAPPINGS = {
        "string": {"target": "Single Line", "notes": ""},
        "textarea": {"target": "Multi Line", "notes": ""},
        "picklist": {"target": "Pick List", "notes": ""},
        "multipicklist": {"target": "Multi Select", "notes": ""},
        "boolean": {"target": "Checkbox", "notes": ""},
        "currency": {"target": "Currency", "notes": ""},
        "date": {"target": "Date", "notes": ""},
        "datetime": {"target": "Date/Time", "notes": ""},
        "reference": {"target": "Lookup", "notes": ""},
        "email": {"target": "Email", "notes": ""},
        "phone": {"target": "Phone", "notes": ""},
        "url": {"target": "URL", "notes": ""},
    }

    def get_object_mapping(self, sf_object: str) -> Dict[str, Any]:
        if sf_object in self.OBJECT_MAPPINGS:
            return self.OBJECT_MAPPINGS[sf_object]
        clean_name = sf_object.replace("__c", "").replace("__mdt", "")
        return {
            "target": clean_name,
            "label": clean_name.replace("_", " "),
            "is_custom": True,
        }

    def get_field_type_mapping(self, sf_type: str) -> Dict[str, Any]:
        return self.FIELD_TYPE_MAPPINGS.get(
            sf_type, {"target": sf_type, "notes": "Review mapping"}
        )

    def get_automation_approach(self, sf_component: Dict) -> str:
        comp_type = sf_component.get("type", "").lower()

        if "trigger" in comp_type:
            return "Zoho Deluge Script (Custom Function)"
        if "flow" in comp_type:
            return "Zoho Blueprint or Workflow"
        if "class" in comp_type:
            name = sf_component.get("name", "").lower()
            if "batch" in name or "schedule" in name:
                return "Zoho Scheduled Function"
            return "Zoho Deluge Custom Function"

        return "Zoho Workflow or Deluge Script"

    def get_system_prompt(self) -> str:
        return """## Zoho CRM Migration

### Object Mappings
Account -> Accounts, Contact -> Contacts, Lead -> Leads,
Opportunity -> Deals, Case -> Cases, Task -> Tasks

### Code Conversion (Apex -> Deluge)
- Apex Trigger -> Deluge Custom Function
- SOQL -> COQL (CRM Object Query Language)
- Classes -> Deluge Scripts

### Deluge Example
```deluge
// Equivalent to Apex trigger
accountRecord = zoho.crm.getRecordById("Accounts", accountId);
if(accountRecord.get("Industry") == null)
{
    updateMap = Map();
    updateMap.put("Industry", "Other");
    zoho.crm.updateRecord("Accounts", accountId, updateMap);
}
```

### Automation
- Flow -> Zoho Blueprint or Workflow
- Scheduled Job -> Scheduled Deluge Function
- Validation Rule -> Zoho Validation Rule
"""

    def _convert_code_impl(self, apex_code: str, component_type: str) -> str:
        return f"""// Converted from Apex {component_type} to Zoho Deluge Script

// Get record
record = zoho.crm.getRecordById("Module", recordId);

// TODO: Convert Apex logic here

// Update record
updateMap = Map();
updateMap.put("Field", "Value");
zoho.crm.updateRecord("Module", recordId, updateMap);
"""
