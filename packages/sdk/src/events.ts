/**
 * EventClient — types and helpers for platform events.
 * Actual subscribe is server-side (Redis Streams); clients can poll or use webhooks.
 */
export interface PlatformEvent {
  id: string;
  type: string;
  source_app: 'orbit' | 'shift' | 'sense' | 'system';
  org_id: string;
  user_id: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

export const EventTypes = {
  ORBIT_WORKFLOW_COMPLETED: 'orbit.workflow.completed',
  ORBIT_INDEX_FINISHED: 'orbit.index.finished',
  AGENT_RUN_COMPLETED: 'agent.run.completed',
  CONNECTOR_STATUS_CHANGED: 'connector.status.changed',
  SENSE_REPORT_READY: 'sense.report.ready',
} as const;

/**
 * EventClient — document event types and payloads. No HTTP API for subscribe (server-side only).
 */
export class EventClient {
  constructor(
    private _apiUrl: string,
    private _token: string
  ) {}

  /** Event type constants for filtering or handling. */
  static get types(): typeof EventTypes {
    return EventTypes;
  }
}
