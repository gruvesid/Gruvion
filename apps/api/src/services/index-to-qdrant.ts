/**
 * Build metadata and wisdom documents/payloads for index-to-Qdrant.
 * Mirrors Python vectorstore logic so IDs and payloads match.
 */

export interface MetadataPayload {
  type: string;
  name: string;
  text: string;
}

export function buildMetadataDocumentsAndPayloads(
  orgId: string,
  metadata: Record<string, unknown>
): { documents: string[]; payloads: MetadataPayload[] } {
  const documents: string[] = [];
  const payloads: MetadataPayload[] = [];

  const objects = (metadata.objects as any[]) || [];
  for (const obj of objects) {
    const objName = obj?.name ?? 'Unknown';
    let objText = `Object: ${objName}\nLabel: ${obj?.label ?? ''}\nFields: ${(obj?.fields?.length ?? 0)}`;
    if (obj?.fields?.length) {
      const names = obj.fields.slice(0, 20).map((f: any) => f?.name ?? '');
      objText += `\nField names: ${names.join(', ')}`;
    }
    documents.push(objText);
    payloads.push({ type: 'object', name: objName, text: objText });
  }

  const apexClasses = (metadata.apexClasses as any[]) || [];
  for (const cls of apexClasses) {
    const clsName = cls?.name ?? 'Unknown';
    let clsText = `Apex Class: ${clsName}\n`;
    if (cls?.body) clsText += String(cls.body).slice(0, 2000);
    documents.push(clsText);
    payloads.push({ type: 'apex_class', name: clsName, text: clsText });
  }

  const triggers = (metadata.apexTriggers as any[]) || [];
  for (const tr of triggers) {
    const name = tr?.name ?? 'Unknown';
    let text = `Apex Trigger: ${name}\nObject: ${tr?.tableEnumOrId ?? ''}\n`;
    if (tr?.body) text += String(tr.body).slice(0, 2000);
    documents.push(text);
    payloads.push({ type: 'trigger', name, text });
  }

  const flows = (metadata.flows as any[]) || [];
  for (const flow of flows) {
    const name = flow?.fullName ?? flow?.name ?? 'Unknown';
    const text = `Flow: ${name}\nType: ${flow?.processType ?? 'Unknown'}\nStatus: ${flow?.status ?? 'Unknown'}`;
    documents.push(text);
    payloads.push({ type: 'flow', name, text });
  }

  const lwc = (metadata.lwcComponents as any[]) || [];
  for (const c of lwc) {
    const name = c?.developerName ?? c?.DeveloperName ?? 'Unknown';
    let text = `Lightning Web Component: ${name}\nLabel: ${c?.masterLabel ?? c?.MasterLabel ?? ''}`;
    const desc = c?.description ?? c?.Description;
    if (desc) text += `\nDescription: ${desc}`;
    documents.push(text);
    payloads.push({ type: 'lwc', name, text });
  }

  const aura = (metadata.auraComponents as any[]) || [];
  for (const c of aura) {
    const name = c?.developerName ?? c?.DeveloperName ?? 'Unknown';
    let text = `Aura Component: ${name}\nLabel: ${c?.masterLabel ?? c?.MasterLabel ?? ''}`;
    const desc = c?.description ?? c?.Description;
    if (desc) text += `\nDescription: ${desc}`;
    documents.push(text);
    payloads.push({ type: 'aura', name, text });
  }

  return { documents, payloads };
}

export interface WisdomPayload {
  text: string;
  objectApiName: string;
  label: string;
  fieldNames: string[];
  groupByHint: string | null;
  org_id: string;
}

export function buildWisdomDocumentsAndPayloads(
  orgId: string,
  objects: { apiName: string; label: string; recordCount: number; fieldNames?: string[]; relationships?: { fromField: string; toObject: string }[] }[]
): { documents: string[]; payloads: WisdomPayload[] } {
  const documents: string[] = [];
  const payloads: WisdomPayload[] = [];

  for (const o of objects) {
    const apiName = o.apiName ?? o.label ?? '';
    const label = o.label ?? apiName;
    const fieldNames = Array.isArray(o.fieldNames) ? o.fieldNames : [];
    const rels = o.relationships ?? [];
    const relNames = rels.map((r) => r.toObject ?? '').filter(Boolean);
    const doc = `Object: ${apiName}. Label: ${label}. Fields: ${fieldNames.slice(0, 30).join(', ')}. Relationships: ${relNames.join(', ')}. Use for: ${label.toLowerCase()}, ${apiName.toLowerCase()}, records, table, chart, bar chart, pie chart, group by, count.`;
    documents.push(doc);
    let groupByHint: string | null = null;
    for (const r of rels.slice(0, 5)) {
      const toObj = r.toObject;
      if (toObj) {
        groupByHint = (r.fromField ? `${r.fromField}_Name` : `${toObj}_Name`) || null;
        break;
      }
    }
    payloads.push({
      text: doc,
      objectApiName: apiName,
      label,
      fieldNames: fieldNames.slice(0, 20),
      groupByHint,
      org_id: orgId,
    });
  }

  return { documents, payloads };
}
