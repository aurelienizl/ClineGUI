import type { Preferences, Profile, Turn } from './api'

export function defaultPreferences(): Preferences {
  return {
    profiles: [],
    servers: [],
    selected: '',
    folder: '',
    theme: 'dark',
    approval: 'read',
    secure: false,
    checkpoints: false,
  }
}

export function modelFor(profile: Profile, mode: Turn['mode']) {
  return (mode === 'plan' && profile.planModel) || profile.model
}
