from abc import ABC, abstractmethod
from typing import Dict, Any, Optional


class BaseCRMAdapter(ABC):
    """Base class for all target CRM adapters"""

    @property
    @abstractmethod
    def name(self) -> str:
        """CRM identifier (e.g., 'dynamics365', 'hubspot')"""
        pass

    @property
    @abstractmethod
    def display_name(self) -> str:
        """Human-readable name"""
        pass

    @property
    @abstractmethod
    def supports_code_migration(self) -> bool:
        """Whether this CRM supports code/plugin migration"""
        pass

    @abstractmethod
    def get_object_mapping(self, sf_object: str) -> Dict[str, Any]:
        """Get target object mapping for a Salesforce object"""
        pass

    @abstractmethod
    def get_field_type_mapping(self, sf_type: str) -> Dict[str, Any]:
        """Get target field type for a Salesforce field type"""
        pass

    @abstractmethod
    def get_automation_approach(self, sf_component: Dict) -> str:
        """Get recommended approach for Salesforce automation"""
        pass

    @abstractmethod
    def get_system_prompt(self) -> str:
        """Get CRM-specific system prompt for LLM"""
        pass

    def convert_code(self, apex_code: str, component_type: str) -> Optional[str]:
        """Convert Apex code to target CRM code (if supported)"""
        if not self.supports_code_migration:
            return None
        return self._convert_code_impl(apex_code, component_type)

    def _convert_code_impl(self, apex_code: str, component_type: str) -> str:
        """Override in subclasses that support code migration"""
        raise NotImplementedError()
