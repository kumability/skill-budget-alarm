# skill-budget-alarm (ﾟДﾟ;)

A Claude Code mod that shows an animated alarm above the prompt when the skill listing goes over its budget and some skill descriptions get cut.

For Codex, there is a separate Stop hook; see [Codex](#codex).

```
╭────────────────────────────────────────────────╮
│ SKILLS OVER BUDGET!   🚨    (ﾟДﾟ;)              │
│ The skill listing is over budget, so some      │
│ skill descriptions are being cut. In           │
│ skillOverrides, set skills you rarely use to   │
│ "name-only" or "off" (for plugin skills, turn  │
│ the plugin off in /plugin), or raise           │
│ skillListingBudgetFraction.                    │
│ ✂ figma:figma-shaders, monthly-sales-check, …  │
│ [Close]                                        │
╰────────────────────────────────────────────────╯
```

## Why

Claude Code sends Claude a list of the available skills with their descriptions. The list has a budget (`skillListingBudgetFraction`, 1% of the context window by default). When the list goes over it, Claude Code shortens descriptions, or drops them and lists skills by name only, so Claude has less to go on when choosing a skill. On Claude Code 2.1.348 the only warning goes to the debug log (`Skill listing over budget: … descriptions will be truncated`); nothing shows on screen while you work (checked in interactive mode by forcing a small budget). This mod keeps an alarm above the prompt until you close it or fix the cause.

## Install

```
/plugin install skill-budget-alarm --marketplace kumability/skill-budget-alarm
```

Or from a shell:

```
claude plugin install skill-budget-alarm --marketplace kumability/skill-budget-alarm
```

## How it works

- It listens for the skill listing that Claude Code attaches for Claude (`prompt.attachment` of type `skill_listing`), in the main conversation only, and matches its lines against the skill names Claude Code reports for the session. A listing with at least half of those skills counts as a full listing; shorter ones are additions and are ignored.
- A listing over budget comes in one of two shapes (checked on 2.1.348): a little over, some descriptions end in `…` and the listing says `This list is shortened`; far over, descriptions are dropped and skills are listed by name only, with no such note. The mod treats both as cut. Your own skills that you set to `"name-only"` are not counted; plugin skills always are, since `skillOverrides` does not apply to them.
- When a full listing comes in cut after one that was not, it shows a toast and a band above the prompt, with the names of the cut skills (`✂ …`). The siren, the face and the colors change every 0.35 seconds.
- When a later full listing is no longer cut, the band goes away by itself. `/clear` and `/resume` also hide it, and the next listing decides whether it comes back.
- Press `Close` to hide the band and stop the animation. It comes back when a listing is cut again after one that was not, or after `/clear` or `/resume` if the listing is still cut.
- With screen reader mode on, the band does not animate.
- The text follows Claude Code's `language` setting at the moment the alarm goes off. Without one, it uses the first of `LC_ALL`, `LC_MESSAGES` and `LANG` that is set to something other than `C` or `POSIX`. It speaks English, Japanese, Chinese (Simplified and Traditional), Korean, Spanish, French, German and Portuguese, and falls back to English.

The check depends on the wording and the shape of the listing on 2.1.348. If a later version changes them, the mod may stay quiet.

## Fixing the cause

- Run `/skill-doctor`: it opens the Stats tab in `/plugin`, which lists each skill's context cost, uses and last use.
- Run `/skills` and press Space to turn your own skills on or off. Plugin skills show as "locked by plugin" there.
- For your own skills, you can also set them to `"name-only"` (listed without a description) or `"off"` in `skillOverrides` in `~/.claude/settings.json`. Plugin skills ignore `skillOverrides` (checked on 2.1.348 with both `"off"` and `"name-only"`): turn the plugin off in `/plugin` instead.
- Or raise `skillListingBudgetFraction` (for example `0.02`). A larger budget costs more tokens every turn.

## Codex

Codex has a skills budget too. On Codex 0.163.0 the skills section of the prompt stays around 39,000 characters, and every description gets an even share of it: about 147 characters with 162 skills, 42 with 362, 12 with 562. Descriptions are cut without any marker. Far over the budget, Codex drops all descriptions and adds a note to the prompt ("Exceeded skills context budget…"). Neither shows on screen (checked in the interactive UI and in `codex exec`).

`codex/check.py` is a Stop hook for Codex, which runs at the end of each turn. It reads the session's transcript and compares each listed description with the `description` in the skill's `SKILL.md`. When any were cut, it shows a message once per session, with the names of the cut skills when it can tell which ones.

```sh
mkdir -p ~/.codex/hooks
curl -fsSL https://raw.githubusercontent.com/kumability/skill-budget-alarm/main/codex/check.py -o ~/.codex/hooks/skill-budget-alarm.py
```

Then add it to `~/.codex/hooks.json`. If the file doesn't exist yet, create it with:

```json
{
  "hooks": {
    "Stop": [
      { "hooks": [{ "type": "command", "command": "python3 -I ~/.codex/hooks/skill-budget-alarm.py", "timeout": 10 }] }
    ]
  }
}
```

If it already has a `Stop` list, add this entry to the end of it:

```json
{ "hooks": [{ "type": "command", "command": "python3 -I ~/.codex/hooks/skill-budget-alarm.py", "timeout": 10 }] }
```

Codex runs a new or changed hook only after you trust it. At the next startup it shows "Hooks need review": choose "Review hooks", select the `Stop` row and press Enter, select the hook whose command is `python3 -I ~/.codex/hooks/skill-budget-alarm.py`, and press `t`. Choosing "Trust all and continue" also works, but it trusts every pending hook.

Once trusted, the message shows under the reply at the end of the first turn of a session (checked on Codex 0.163.0):

```
↳ Hook · 🚨 (ﾟДﾟ;) The skill listing is over budget, so skill descriptions are being cut. Remove skills or plugins you rarely use.
    ✂ imagegen, openai-docs, skill-installer, … +149
```

- The message is in Japanese when `LC_ALL` or `LC_MESSAGES` starts with `ja`, or, when neither is set, when macOS's first preferred language (or `LANG` elsewhere) is Japanese. Otherwise it is in English.
- The Codex desktop app (0.177.4 and 0.178 alphas) has a smaller budget. With about 160 skills it drops every description and lists names only, and the hook flags that too. In the desktop app the message shows as a card above the input box (checked on 0.178.0-alpha.5).
- When a transcript has no skills section, the hook reads Codex's log (`~/.codex/logs_*.sqlite`) instead and shows only the number of cut skills.
- The check depends on the shape of the listing on Codex 0.163.0. If a later version changes it, the hook stays quiet.
- To fix the cause, remove skills you rarely use from `~/.agents/skills` (or the project's `.agents/skills`), or uninstall plugins you rarely use with `codex plugin remove`.

## License

MIT
