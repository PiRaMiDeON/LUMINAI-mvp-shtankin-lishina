import type { Block, BlockResult, OrderSnapshot } from './domain.js';

export interface OrderRow extends OrderSnapshot {
  title: string | null;
  category: string | null;
  createdAt: string;
  updatedAt: string;
  statusChangedAt: string;
  hasUnread: boolean;
  escalationDescription?: string | null;
}
export interface ChatMessage { id: string; sequence: number; role: 'client'|'manager'; text: string; createdAt: string }
export interface JobLease { jobId: string; attemptId: string; token: string; expiresAt: string; block: Block; input: Record<string, unknown> }
export interface ResultAck { accepted: true; duplicate: boolean }
export interface ApprovalInput { escalationId: string; decision: 'approve'|'reject'; comment: string | null; idempotencyKey: string }

export interface Store {
  createOrder(input: { message: string; secretHash: string; idempotencyKey: string; requestHash: string }): Promise<{ orderId: string; status: 'new'|'rejected'; createdAt: string; idempotent: boolean }>;
  getChatOrder(orderId: string, secretHash: string): Promise<OrderRow | null>;
  listChatMessages(orderId: string, secretHash: string, after: string | null, limit: number): Promise<{ items: ChatMessage[]; nextCursor: string | null; pollCursor: string }>;
  addClientMessage(input: { orderId: string; secretHash: string; text: string; idempotencyKey: string; requestHash: string }): Promise<{ id: string; role: 'client'; text: string; createdAt: string }>;
  getPublishedArtifact(orderId: string, secretHash: string): Promise<{ filename: string; text: string } | null>;
  getOverview(): Promise<Record<string, unknown>>;
  listOrders(status: string | null, cursor: string | null, limit: number): Promise<Record<string, unknown>>;
  getOrder(orderId: string): Promise<Record<string, unknown> | null>;
  listMessages(orderId: string, cursor: string | null, limit: number): Promise<Record<string, unknown> | null>;
  listEvents(orderId: string, cursor: string | null, limit: number): Promise<Record<string, unknown> | null>;
  markRead(orderId: string, throughMessageId: string): Promise<boolean | null>;
  resolveApproval(orderId: string, input: ApprovalInput): Promise<Record<string, unknown>>;
  setPause(on: boolean): Promise<{ outbound_paused: boolean }>;
  validateJobResult(jobId: string, raw: unknown, attemptId: string, leaseToken: string): Promise<BlockResult>;
  claimJob(): Promise<JobLease | null>;
  heartbeat(jobId: string, attemptId: string, leaseToken: string, leaseSeconds: number): Promise<string | null>;
  acceptJobResult(input: { jobId: string; attemptId: string; leaseToken: string; outcome: 'success'|'failure'; result?: BlockResult; error?: { code: string; message: string }; providerRequestId: string | null; payloadHash: string }): Promise<ResultAck>;
  expireLeases(): Promise<number>;
  close(): Promise<void>;
}
