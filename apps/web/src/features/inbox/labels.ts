import type { MessageKey } from '../../shared/i18n';
import type { MediaKind, MessageKind } from './api';

export const KIND_LABEL: Record<Exclude<MessageKind, 'text'>, MessageKey> = {
  image: 'inbox.kind.image',
  audio: 'inbox.kind.audio',
  video: 'inbox.kind.video',
  document: 'inbox.kind.document',
  sticker: 'inbox.kind.sticker',
  location: 'inbox.kind.location',
  contact: 'inbox.kind.contact',
  unsupported: 'inbox.kind.unsupported',
};

const REASONS: Record<string, MessageKey> = {
  too_large: 'inbox.reason.too_large',
  quota: 'inbox.reason.quota',
  not_delivered: 'inbox.reason.not_delivered',
  not_image: 'inbox.reason.not_image',
  dimensions: 'inbox.reason.dimensions',
};

export const reasonKey = (reason: string | undefined): MessageKey =>
  (reason !== undefined && Object.hasOwn(REASONS, reason) && REASONS[reason]) || 'state.unknown';

export const kindKey = (kind: MediaKind | MessageKind): MessageKey | undefined =>
  Object.hasOwn(KIND_LABEL, kind) ? KIND_LABEL[kind as Exclude<MessageKind, 'text'>] : undefined;

const CAUSES: Record<string, MessageKey> = {
  INTEGRATION_UNAVAILABLE: 'inbox.send.cause.integrationUnavailable',
  REJECTED: 'inbox.send.cause.rejected',
};

export const sendCauseKey = (cause: string): MessageKey =>
  (Object.hasOwn(CAUSES, cause) && CAUSES[cause]) || 'inbox.send.cause.unknown';
