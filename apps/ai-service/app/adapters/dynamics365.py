from typing import Dict, Any
from .base import BaseCRMAdapter


class Dynamics365Adapter(BaseCRMAdapter):
    """Adapter for Microsoft Dynamics 365"""

    name = "dynamics365"
    display_name = "Microsoft Dynamics 365"
    supports_code_migration = True

    OBJECT_MAPPINGS = {
        "Account": {"target": "account", "label": "Account"},
        "Contact": {"target": "contact", "label": "Contact"},
        "Lead": {"target": "lead", "label": "Lead"},
        "Opportunity": {"target": "opportunity", "label": "Opportunity"},
        "Case": {"target": "incident", "label": "Case"},
        "Task": {"target": "task", "label": "Task"},
        "Event": {"target": "appointment", "label": "Appointment"},
        "Campaign": {"target": "campaign", "label": "Campaign"},
        "Product2": {"target": "product", "label": "Product"},
    }

    FIELD_TYPE_MAPPINGS = {
        "string": {"target": "SingleLine.Text", "notes": "Max 4000 chars"},
        "textarea": {"target": "Multiple Lines of Text", "notes": "Memo field"},
        "picklist": {"target": "Option Set", "notes": "Create Choice first"},
        "multipicklist": {"target": "MultiSelect Option Set", "notes": "D365 v9+"},
        "boolean": {"target": "Two Options", "notes": "Yes/No"},
        "currency": {"target": "Currency", "notes": "With currency field"},
        "date": {"target": "Date Only", "notes": ""},
        "datetime": {"target": "Date and Time", "notes": ""},
        "reference": {"target": "Lookup", "notes": "Create relationship"},
        "email": {"target": "Email", "notes": ""},
        "phone": {"target": "Phone", "notes": ""},
        "url": {"target": "URL", "notes": ""},
    }

    def get_object_mapping(self, sf_object: str) -> Dict[str, Any]:
        if sf_object in self.OBJECT_MAPPINGS:
            return self.OBJECT_MAPPINGS[sf_object]
        # Custom object
        clean_name = sf_object.replace("__c", "").replace("__mdt", "").lower()
        return {
            "target": f"new_{clean_name}",
            "label": sf_object.replace("__c", "").replace("_", " "),
            "is_custom": True,
        }

    def get_field_type_mapping(self, sf_type: str) -> Dict[str, Any]:
        return self.FIELD_TYPE_MAPPINGS.get(
            sf_type, {"target": sf_type, "notes": "Manual mapping required"}
        )

    def get_automation_approach(self, sf_component: Dict) -> str:
        comp_type = sf_component.get("type", "").lower()

        if "trigger" in comp_type:
            return "C# Plugin (IPlugin interface)"
        if "flow" in comp_type:
            process_type = sf_component.get("processType", "")
            if process_type == "Flow":
                return "Power Apps + Power Automate"
            return "Power Automate Cloud Flow"
        if "class" in comp_type:
            name = sf_component.get("name", "").lower()
            if "batch" in name:
                return "Azure Function"
            if "schedule" in name:
                return "Scheduled Cloud Flow"
            if "controller" in name:
                return "Custom API"
            return "C# Plugin"

        return "Power Automate or Plugin"

    def get_system_prompt(self) -> str:
        return """## Microsoft Dynamics 365 Migration

### Object Mappings
Account -> account, Contact -> contact, Lead -> lead, Opportunity -> opportunity,
Case -> incident, Task -> task, Campaign -> campaign, Custom__c -> new_custom

### Code Conversion (Apex -> C#)
- Trigger -> Plugin (IPlugin interface)
- SOQL -> QueryExpression or FetchXML
- Trigger.new -> context.InputParameters["Target"]
- insert/update/delete -> service.Create/Update/Delete
- System.debug() -> tracingService.Trace()

### Automation
- Flow -> Power Automate Cloud Flow
- Scheduled Job -> Scheduled Flow or Azure Function
- Validation Rule -> Business Rule or Plugin
"""

    def _convert_code_impl(self, apex_code: str, component_type: str) -> str:
        return f"""// Converted from Apex {component_type} to C# Plugin
using Microsoft.Xrm.Sdk;
using System;

namespace Plugins
{{
    public class ConvertedPlugin : IPlugin
    {{
        public void Execute(IServiceProvider serviceProvider)
        {{
            var context = (IPluginExecutionContext)serviceProvider.GetService(typeof(IPluginExecutionContext));
            var serviceFactory = (IOrganizationServiceFactory)serviceProvider.GetService(typeof(IOrganizationServiceFactory));
            var service = serviceFactory.CreateOrganizationService(context.UserId);
            var tracingService = (ITracingService)serviceProvider.GetService(typeof(ITracingService));

            try
            {{
                var target = (Entity)context.InputParameters["Target"];
                // TODO: Convert Apex logic here
                tracingService.Trace("Plugin executed successfully");
            }}
            catch (Exception ex)
            {{
                throw new InvalidPluginExecutionException(ex.Message);
            }}
        }}
    }}
}}"""
