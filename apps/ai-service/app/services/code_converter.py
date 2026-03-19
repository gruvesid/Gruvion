import json
import logging
import re
from typing import Optional, AsyncGenerator
from openai import AsyncOpenAI

from app.config import settings
from app.adapters import get_adapter
from app.services.llm_client import get_llm_client, llm_chat_completion_with_usage, llm_chat_completion_stream

logger = logging.getLogger(__name__)


def _extract_xml_block(text: str, tag: str) -> Optional[str]:
    """Extract content from <tag>...</tag>. Returns None if tag not found."""
    pattern = rf'<{tag}>(.*?)</{tag}>'
    m = re.search(pattern, text, re.DOTALL | re.IGNORECASE)
    return m.group(1).strip() if m else None


def _parse_notes(text: str) -> list:
    """Extract <notes>...</notes> block and split into list of non-empty lines."""
    block = _extract_xml_block(text, 'notes')
    if not block:
        return []
    return [line.strip() for line in block.splitlines() if line.strip()]


def _parse_converted_code(text: str) -> str:
    """Extract <converted>...</converted> if present, else strip markdown fences."""
    converted = _extract_xml_block(text, 'converted')
    if converted:
        # Also strip any interior code-fence lines the AI may have embedded
        return "\n".join(
            line for line in converted.splitlines()
            if not re.match(r"^\s*```", line)
        )
    # Strip outer markdown code fence
    stripped = text.strip()
    if stripped.startswith('```'):
        lines = stripped.split('\n')
        if lines[-1].strip() == '```':
            lines = lines[1:-1]
        else:
            lines = lines[1:]
        stripped = '\n'.join(lines).strip()
    # Strip any remaining interior code-fence lines (e.g. embedded in AI comments/examples)
    stripped = "\n".join(
        line for line in stripped.splitlines()
        if not re.match(r"^\s*```", line)
    )
    return stripped


CONVERSION_PROMPT = """You are an expert code converter specializing in converting Salesforce Apex code to {target_crm} code.

## Conversion Rules

### Structure
- Apex Trigger → C# Plugin class implementing IPlugin
- Trigger.new → context.InputParameters["Target"] as Entity
- Trigger.old → context.PreEntityImages["PreImage"]
- trigger.isInsert → context.MessageName == "Create"
- trigger.isUpdate → context.MessageName == "Update"
- trigger.isDelete → context.MessageName == "Delete"

### Data Operations
- SOQL query → QueryExpression or FetchXML
- insert record → service.Create(entity)
- update record → service.Update(entity)
- delete record → service.Delete(entityName, id)
- Database.query() → service.RetrieveMultiple(query)

### Types
- Id → Guid
- String → string
- Integer → int
- Decimal → decimal or Money
- Boolean → bool
- Date → DateTime
- List<> → EntityCollection or List<>

### Error Handling
- System.debug() → tracingService.Trace()
- try/catch → try/catch with InvalidPluginExecutionException

### Important
- Always include using statements
- Register plugin for correct message and stage
- Use IOrganizationService for data operations
- Use ITracingService for logging

Convert the following Apex code to a C# Plugin. Include comments explaining the conversion.

Wrap your converted code in <converted>...</converted> tags.
Wrap any conversion notes, warnings, or tips in <notes>...</notes> tags (one note per line).
"""


class CodeConverter:
    """Converts Apex code to C# Plugin code"""

    def __init__(self):
        self.client = None
        if settings.openai_api_key:
            self.client = AsyncOpenAI(api_key=settings.openai_api_key)

    async def convert(
        self,
        code: str,
        component_type: str,
        target_crm: str = "dynamics365",
        llm_provider: Optional[str] = None,
        llm_api_key: Optional[str] = None,
        llm_model: Optional[str] = None,
        rulebook_system_prompt: Optional[str] = None,
        rulebook_rules: Optional[str] = None,
        field_mapping_context: Optional[str] = None,
    ) -> dict:
        """Convert Apex code to target CRM code"""

        adapter = get_adapter(target_crm)

        if not adapter.supports_code_migration:
            return {
                "converted_code": "",
                "target_language": "N/A",
                "target_crm": adapter.display_name,
                "notes": [
                    f"{adapter.display_name} does not support server-side code.",
                    adapter.get_automation_approach({"type": component_type}),
                ],
            }

        # Determine target language
        if component_type == "flow":
            target_language = "Power Automate JSON"
        elif target_crm == "dynamics365":
            target_language = "C#"
        elif target_crm == "zoho":
            target_language = "Deluge"
        else:
            target_language = "N/A"

        # Resolve LLM client: user override → default
        client = get_llm_client(llm_provider, llm_api_key, fallback_client=self.client)
        model = llm_model or settings.openai_chat_model

        if not client:
            converted = adapter.convert_code(code, component_type) or self._template_conversion(code, component_type)
            return {
                "converted_code": converted,
                "target_language": target_language,
                "target_crm": adapter.display_name,
                "notes": ["Template conversion - No LLM provider configured"],
            }

        try:
            # Build system message: rulebook overrides default prompt
            crm_prompt = adapter.get_system_prompt()
            if rulebook_system_prompt:
                # For flows: rulebook is self-contained (PA JSON output). Skip crm_prompt
                # because D365 adapter contains "Apex → C# IPlugin" instructions that override it.
                if component_type == "flow":
                    system_content = rulebook_system_prompt
                else:
                    system_content = f"{rulebook_system_prompt}\n\n{crm_prompt}"
            else:
                system_content = f"{CONVERSION_PROMPT.format(target_crm=adapter.display_name)}\n\n{crm_prompt}"

            # Label source correctly per component type
            source_label = "Salesforce Flow Definition (JSON)" if component_type == "flow" else "Apex Code"
            user_parts = [f"Component type: {component_type}"]
            if rulebook_rules:
                user_parts.append(f"\n## Conversion Rules\n{rulebook_rules}")
            if field_mapping_context:
                user_parts.append(f"\n## Field Mapping (Salesforce → {adapter.display_name})\n{field_mapping_context}")
            user_parts.append(f"\n## {source_label}\n```\n{code}\n```")
            user_content = "\n".join(user_parts)

            # Flows produce large JSON — use higher token limit
            max_tok = 6000 if component_type == "flow" else 3000
            result = await llm_chat_completion_with_usage(
                client=client,
                model=model,
                messages=[
                    {"role": "system", "content": system_content},
                    {"role": "user", "content": user_content},
                ],
                temperature=0.3,
                max_tokens=max_tok,
            )
            raw = result["content"]
            converted_code = _parse_converted_code(raw)
            notes = _parse_notes(raw)

            return {
                "converted_code": converted_code,
                "target_language": target_language,
                "target_crm": adapter.display_name,
                "notes": notes,
                "usage": result["usage"],
            }

        except Exception as e:
            logger.error(f"Code conversion error ({llm_provider or 'openai'}): {e}")
            converted = adapter.convert_code(code, component_type) or self._template_conversion(code, component_type)
            return {
                "converted_code": converted,
                "target_language": target_language,
                "target_crm": adapter.display_name,
                "notes": [f"LLM conversion failed, using template: {str(e)}"],
            }

    async def convert_stream(
        self,
        code: str,
        component_type: str,
        target_crm: str = "dynamics365",
        llm_provider: Optional[str] = None,
        llm_api_key: Optional[str] = None,
        llm_model: Optional[str] = None,
        rulebook_system_prompt: Optional[str] = None,
        rulebook_rules: Optional[str] = None,
        field_mapping_context: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        """Streaming code conversion. Yields SSE-formatted events."""

        adapter = get_adapter(target_crm)
        if component_type == "flow":
            target_language = "Power Automate JSON"
        elif target_crm == "dynamics365":
            target_language = "C#"
        elif target_crm == "zoho":
            target_language = "Deluge"
        else:
            target_language = "N/A"

        if not adapter.supports_code_migration:
            msg = f"{adapter.display_name} does not support server-side code."
            yield f"data: {json.dumps({'type': 'chunk', 'content': msg})}\n\n"
            yield f"data: {json.dumps({'type': 'done', 'usage': {'input_tokens': 0, 'output_tokens': 0, 'model': 'none'}, 'full_content': msg, 'target_language': target_language, 'target_crm': adapter.display_name})}\n\n"
            return

        client = get_llm_client(llm_provider, llm_api_key, fallback_client=self.client)
        model = llm_model or settings.openai_chat_model

        if not client:
            converted = adapter.convert_code(code, component_type) or self._template_conversion(code, component_type)
            yield f"data: {json.dumps({'type': 'chunk', 'content': converted})}\n\n"
            yield f"data: {json.dumps({'type': 'done', 'usage': {'input_tokens': 0, 'output_tokens': 0, 'model': 'none'}, 'full_content': converted, 'target_language': target_language, 'target_crm': adapter.display_name, 'notes': ['Template conversion - No LLM provider configured']})}\n\n"
            return

        # Emit metadata event
        yield f"data: {json.dumps({'type': 'meta', 'target_language': target_language, 'target_crm': adapter.display_name})}\n\n"

        try:
            # Build system message: rulebook overrides default prompt
            crm_prompt = adapter.get_system_prompt()
            if rulebook_system_prompt:
                # For flows: rulebook is self-contained (PA JSON output). Skip crm_prompt
                # because D365 adapter contains "Apex → C# IPlugin" instructions that override it.
                if component_type == "flow":
                    system_content = rulebook_system_prompt
                else:
                    system_content = f"{rulebook_system_prompt}\n\n{crm_prompt}"
            else:
                system_content = f"{CONVERSION_PROMPT.format(target_crm=adapter.display_name)}\n\n{crm_prompt}"

            # Label source correctly per component type
            source_label = "Salesforce Flow Definition (JSON)" if component_type == "flow" else "Apex Code"
            user_parts = [f"Component type: {component_type}"]
            if rulebook_rules:
                user_parts.append(f"\n## Conversion Rules\n{rulebook_rules}")
            if field_mapping_context:
                user_parts.append(f"\n## Field Mapping (Salesforce → {adapter.display_name})\n{field_mapping_context}")
            user_parts.append(f"\n## {source_label}\n```\n{code}\n```")
            user_content = "\n".join(user_parts)

            max_tok = 6000 if component_type == "flow" else 3000
            async for event in llm_chat_completion_stream(
                client=client,
                model=model,
                messages=[
                    {"role": "system", "content": system_content},
                    {"role": "user", "content": user_content},
                ],
                temperature=0.3,
                max_tokens=max_tok,
            ):
                yield event
        except Exception as e:
            logger.error(f"Streaming conversion error ({llm_provider or 'openai'}): {e}")
            yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"

    def _template_conversion(self, code: str, component_type: str) -> str:
        """Fallback template conversion"""
        return f"""using System;
using Microsoft.Xrm.Sdk;

namespace SF2D365.Plugins
{{
    /// <summary>
    /// Converted from Salesforce {component_type}
    /// Original code provided below for reference
    /// </summary>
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

                // TODO: Convert the following Apex logic to C#
                // Original {component_type} code:
                /*
{code}
                */

                tracingService.Trace("Plugin executed successfully");
            }}
            catch (Exception ex)
            {{
                tracingService.Trace("Error: " + ex.Message);
                throw new InvalidPluginExecutionException(ex.Message);
            }}
        }}
    }}
}}"""


# Singleton
code_converter = CodeConverter()
