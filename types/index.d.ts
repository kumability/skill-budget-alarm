export type Frame = number

declare module 'claude-code' {
  interface PluginState {
    'skill-budget-alarm': { isShortened: boolean; isDismissed: boolean; fullEntries: number; frame: Frame; lang: string }
  }
}
