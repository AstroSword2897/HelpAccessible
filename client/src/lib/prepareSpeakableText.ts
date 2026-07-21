/**
 * Thin client re-export. Prefer server prepare via speakCommunicationPhrase /
 * /api/voice/prepare-speakable so exceptions + G2P stay authoritative.
 */
export {
  prepareSpeakableText,
  prepareSpeakableTextAsync,
  mergeOverrideMaps,
  shouldTryG2p,
} from "@shared/pronunciation/prepareSpeakableText";
