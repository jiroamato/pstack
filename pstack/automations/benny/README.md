# benny

benny gives you two automations (claude code scheduled tasks, or codex automations) for slack issue reports. one triages each report. the other reproduces confirmed bugs and may prepare a small draft fix.

the files in this directory are dormant setup and automation sources. they do not appear as slash skills.

## set it up

1. point your agent at [`FOR_AGENTS.md`](./FOR_AGENTS.md) and name the target repository.
2. let setup merge this whole directory into the target at `.pstack/automations/benny/`. it must preserve destination-only files and review conflicts instead of overwriting local edits.
3. let setup enable pstack for the target repository for shared dependencies. on claude code that is `.claude/settings.json`:

```json
{
	"extraKnownMarketplaces": {
		"pstack-plugins": {
			"source": { "source": "github", "repo": "jiroamato/pstack" }
		}
	},
	"enabledPlugins": { "pstack@pstack-plugins": true }
}
```

   on codex, install pstack for the user who runs the automations (`codex plugin marketplace add jiroamato/pstack`, then `codex plugin add pstack`).

4. keep user-owned configuration outside the copied pack, for example in `.pstack/benny/`. adapt [`configuration.example.yaml`](./templates/configuration.example.yaml) and [`feature-map.example.md`](./skills/reproduce-and-fix-issues/references/feature-map.example.md).
5. commit the pstack settings (`.claude/settings.json` on claude code), `.pstack/automations/benny/`, and any secret-free configuration before enabling either automation.
6. review each new automation draft or update existing automations in their editors. then send a harmless test report and verify every source-channel post stays in the original thread.
