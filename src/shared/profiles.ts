import type { Preferences, Profile, Turn } from './api'

export const openAIBaseURL = 'https://api.openai.com/v1'
const openAIHost = new URL(openAIBaseURL).hostname

export function isOpenAI(endpoint: URL | null) {
  return endpoint?.hostname.replace(/\.$/, '') === openAIHost
}

export function defaultPreferences(): Preferences {
  return {
    profiles: [],
    servers: [],
    selected: '',
    folder: '',
    theme: 'dark',
    approval: 'read',
    secure: false,
  }
}

export function modelFor(profile: Profile, mode: Turn['mode']) {
  return (mode === 'plan' && profile.planModel) || profile.model
}
