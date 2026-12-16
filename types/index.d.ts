export type Frame = number

declare module 'claude-code' {
  interface PluginState {
    'skill-budget-alarm': { isShortened: boolean; frame: Frame; isDismissed: boolean; lang: string }
  }
}
