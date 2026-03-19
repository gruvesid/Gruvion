import fs from 'fs';
import path from 'path';

const DATA_DIR = path.join(__dirname, '..', '..', 'data', 'deployments');

export function ensurePlanDir(planId: string): string {
  const dir = path.join(DATA_DIR, planId, 'items');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(DATA_DIR, planId);
}

export function writeArtifact(planId: string, filename: string, data: any): void {
  const planDir = ensurePlanDir(planId);
  fs.writeFileSync(path.join(planDir, filename), JSON.stringify(data, null, 2), 'utf-8');
}

export function writeItemArtifact(planId: string, itemId: string, filename: string, data: any): void {
  const itemDir = path.join(DATA_DIR, planId, 'items', itemId);
  fs.mkdirSync(itemDir, { recursive: true });
  fs.writeFileSync(path.join(itemDir, filename), JSON.stringify(data, null, 2), 'utf-8');
}

export function readArtifact(planId: string, filename: string): any | null {
  try {
    const content = fs.readFileSync(path.join(DATA_DIR, planId, filename), 'utf-8');
    return JSON.parse(content);
  } catch {
    return null;
  }
}

export function readItemArtifact(planId: string, itemId: string, filename: string): any | null {
  try {
    const content = fs.readFileSync(path.join(DATA_DIR, planId, 'items', itemId, filename), 'utf-8');
    return JSON.parse(content);
  } catch {
    return null;
  }
}

export function deletePlanArtifacts(planId: string): void {
  const planDir = path.join(DATA_DIR, planId);
  try {
    fs.rmSync(planDir, { recursive: true, force: true });
  } catch {
    // Directory may not exist
  }
}
