'use client';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const TARGET_CRMS = [
  { id: 'dynamics365', name: 'Microsoft Dynamics 365', badge: 'D365' },
  { id: 'hubspot', name: 'HubSpot CRM', badge: 'HS' },
  { id: 'zoho', name: 'Zoho CRM', badge: 'Zoho' },
  { id: 'pipedrive', name: 'Pipedrive', badge: 'PD', disabled: true },
];

interface Props {
  value: string;
  onChange: (value: string) => void;
}

export function TargetCRMSelector({ value, onChange }: Props) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-64">
        <SelectValue placeholder="Select target CRM" />
      </SelectTrigger>
      <SelectContent>
        {TARGET_CRMS.map((crm) => (
          <SelectItem key={crm.id} value={crm.id} disabled={crm.disabled}>
            <span className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-8 h-5 rounded text-xs font-medium bg-primary/10 text-primary">
                {crm.badge}
              </span>
              {crm.name}
              {crm.disabled && (
                <span className="ml-1 text-xs text-muted-foreground">
                  (Coming soon)
                </span>
              )}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
