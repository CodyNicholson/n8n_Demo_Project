import { WebhookVisual, ItemsVisual, ExpressionsVisual, PublishVisual } from './BasicsVisuals.jsx';
import { IfSwitchVisual, MergeVisual, LoopVisual, TransformVisual, WaitVisual, SubWorkflowVisual } from './FlowVisuals.jsx';
import { CodeJsVisual, CodePythonVisual, HttpVisual, CredentialsVisual, DataTablesVisual } from './CodeVisuals.jsx';
import { ErrorHandlingVisual, ErrorWorkflowVisual, ExecutionsVisual, ScheduleVisual } from './ErrorVisuals.jsx';
import { AgentVisual, McpVisual } from './AiVisuals.jsx';
import { PublicApiVisual, TagsVisual, ImportExportVisual } from './PlatformVisuals.jsx';
import { QueueVisual, SandboxVisual, AuditVisual, HealthVisual } from './OpsVisuals.jsx';
import { PairedVisual, OncePerItemVisual } from './MistakeVisuals.jsx';

// Maps each demo's `visual` name (see demos/catalog.js) to the component that draws its data
export const VISUALS = {
  'webhook-respond': WebhookVisual,
  items: ItemsVisual,
  expressions: ExpressionsVisual,
  'publish-versions': PublishVisual,
  'if-switch': IfSwitchVisual,
  merge: MergeVisual,
  'loop-batches': LoopVisual,
  transform: TransformVisual,
  wait: WaitVisual,
  'sub-workflows': SubWorkflowVisual,
  'code-js': CodeJsVisual,
  'code-python': CodePythonVisual,
  'http-request': HttpVisual,
  credentials: CredentialsVisual,
  'data-tables': DataTablesVisual,
  'error-handling': ErrorHandlingVisual,
  'error-workflow': ErrorWorkflowVisual,
  'executions-api': ExecutionsVisual,
  'schedule-trigger': ScheduleVisual,
  'ai-agent': AgentVisual,
  'mcp-server': McpVisual,
  'public-api': PublicApiVisual,
  'tags-and-licensing': TagsVisual,
  'import-export': ImportExportVisual,
  'queue-mode': QueueVisual,
  'security-sandbox': SandboxVisual,
  'security-audit': AuditVisual,
  'health-metrics': HealthVisual,
  'paired-items': PairedVisual,
  'once-per-item': OncePerItemVisual,
};
