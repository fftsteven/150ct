# 150ct plugin for Claude

Plan get-togethers from Claude with free, no sign-up 150ct links. Ask for help with a party, a trip, Secret Santa, a golf round or a call across time zones; Claude asks a couple of short questions and makes the links your group needs.

What's inside:

- **150ct MCP server** (`https://150ct.com/mcp`): makes date polls, potluck sheets, gift exchanges, registries, football squares, golf scorecards and expense splits, and compares time zones.
- **group-planner skill**: maps any group plan to the right 150ct tools, asks only what's missing, makes one link at a time and offers the next. It never picks dates, dishes or winners for you and never makes up guests. If the MCP server isn't connected, it hands back prefill links instead.

## Install in Claude Code

```
/plugin marketplace add fftsteven/150ct
/plugin install 150ct@150ct
```

## Use the skill in the Claude app

Zip the `skills/group-planner` folder and upload it in Settings, Capabilities, Skills. Add the connector too (Settings, Connectors, Add custom connector, `https://150ct.com/mcp`) so Claude can make the links directly.

## Keep it accurate

`test/plugin.test.js` fails if a tool on the MCP server or a page in `public/llms.txt` is missing from the skill. When a new tool ships, add it to the table in `SKILL.md` and its prefill line.
