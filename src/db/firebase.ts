import { existsSync, readFileSync } from 'node:fs';
import {
  cert,
  getApps,
  initializeApp,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { EnvConfig } from '../config/env.js';

export function initFirestore(config: EnvConfig): Firestore {
  if (getApps().length === 0) {
    if (config.firebaseServiceAccountJson) {
      const parsed = JSON.parse(
        config.firebaseServiceAccountJson,
      ) as ServiceAccount;
      initializeApp({
        credential: cert(parsed),
        projectId: config.firebaseProjectId ?? parsed.projectId,
      });
    } else if (
      config.firebaseServiceAccountPath &&
      existsSync(config.firebaseServiceAccountPath)
    ) {
      const raw = readFileSync(config.firebaseServiceAccountPath, 'utf-8');
      const parsed = JSON.parse(raw) as ServiceAccount;
      initializeApp({
        credential: cert(parsed),
        projectId: config.firebaseProjectId ?? parsed.projectId,
      });
    } else if (process.env.FIRESTORE_EMULATOR_HOST) {
      initializeApp({
        projectId: config.firebaseProjectId ?? 'chat-app-local',
      });
    } else {
      initializeApp({
        projectId: config.firebaseProjectId,
      });
    }
  }

  return getFirestore();
}
