import { usesEmulators } from '../firebase'
import { demoProjectId, emulatorHost, emulatorPorts, functionsRegion } from './emulatorPorts'

export function oauthDecisionUrl(): string {
  if (usesEmulators) {
    return `http://${emulatorHost}:${emulatorPorts.functions}/${demoProjectId}/${functionsRegion}/oauth/decision`
  }
  return '/oauth/decision'
}
