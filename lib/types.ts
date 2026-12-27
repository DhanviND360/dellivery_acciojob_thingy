export type Lang = 'en' | 'hinglish' | 'hi' | 'ta';
export type Slot = 'morning' | 'afternoon' | 'evening';
export type Reason = 'unreachable' | 'address' | 'cod' | 'refused' | 'future';
export type Address = { line1: string; landmark?: string; city: string; pincode: string };

export type Ndr = {
  ndr_id: string; awb: string; brand: string; reason_code: string; courier_remark: string;
  attempt_no: number; attempted_at: string; payment_mode: string; cod_amount: number;
  customer: { name: string; phone: string; preferred_language: string | null };
  address: Address; items: { sku: string; name: string; qty: number }[]; status?: string;
};

// What the customer says yes to in one go.
export type Plan = {
  address?: Address;
  prepaid?: boolean;
  reattempt?: { date: string; slot: Slot };
  rto?: { reason: string };
};
export type Draft = {
  wantAddress?: boolean; line1?: string; landmark?: string; pincode?: string; city?: string;
  landmarkAsked?: boolean; addressAsked?: boolean; date?: string; slot?: Slot; prepaid?: boolean;
};
export type Asking = 'day' | 'slot' | 'address' | 'landmark' | 'pincode' | 'choice' | null;
export type Stage = 'open' | 'confirm' | 'done' | 'closed' | 'opted_out';
export type Outcome = 'reattempt' | 'address_update' | 'prepaid' | 'rto' | 'opt_out' | 'closed_polite' | 'needs_human';

export type Message = { at: string; from: 'agent' | 'customer' | 'human'; text: string; channel?: 'chat' | 'voice' };
export type TimelineEvent = { at: string; type: string; detail: string };
export type Write = {
  id: string; action: 'address' | 'payment-mode' | 'reattempt' | 'rto' | 'opt-out';
  body: Record<string, unknown>; key: string; status: 'pending' | 'done' | 'rejected'; error?: string;
};

export type Conversation = {
  id: string; source: 'console' | 'eval' | 'webhook' | 'demo';
  awb: string; tmsKeyEnc: string; ndr: Ndr; reason: Reason;
  lang: Lang; langFromCustomer: boolean; stage: Stage; asking: Asking;
  draft: Draft; plan: Plan | null; applied: Plan; rev: number; writes: Write[];
  outcome: Outcome | null; paymentLink?: string | null;
  unclear: number; needsHuman: boolean; takeover: boolean; call: 'ringing' | 'active' | null;
  addressOk?: boolean; reminded: boolean; lastCustomerAt: string | null; createdAt: string; updatedAt: string; resolvedAt: string | null;
  messages: Message[]; timeline: TimelineEvent[]; llm: { calls: number; inr: number };
};
export type BrandConfig = {
  tone: 'friendly' | 'formal'; languages: Lang[];
  actions: { reschedule: boolean; address: boolean; prepaid: boolean; voice: boolean };
};
