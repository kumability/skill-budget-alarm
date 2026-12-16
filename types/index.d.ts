export type Frame = number

declare module 'claude-code' {
  interface PluginState {
    'skill-budget-alarm': { isShortened: boolean; isDismissed: boolean; cutNames: string[]; frame: Frame; lang: string }
  }
}
