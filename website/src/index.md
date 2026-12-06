---
layout: home

hero:
  name: Miwarang Delegate
  text: Prompt-driven delegation across harnesses
  tagline: Hand a complete task prompt to OpenCode CLI, Command Code, Koma, or any command-line agent. Every harness keeps owning its model and agent — Miwarang never selects one.
  actions:
    - theme: brand
      text: Get started
      link: /guide/introduction
    - theme: alt
      text: Install
      link: /guide/install
    - theme: alt
      text: View on GitHub
      link: https://github.com/itokun99/miwarang

features:
  - icon: 🧭
    title: Delegation chain
    details: Configure an ordered chain of backends. Provider failures such as quota exhaustion or rate limits advance to the next backend automatically.
  - icon: 🔌
    title: Four host shapes, one core
    details: A Senpi/OMO extension, an OpenCode V2 plugin, Pi/OMP extensions, and a stdio MCP server for any MCP-speaking host.
  - icon: 🧰
    title: Any command-line agent
    details: The command backend runs any executable with argv placeholders for agent and cwd. Prompts are never interpolated into a shell string.
  - icon: 🛡️
    title: Model-agnostic by design
    details: Backends receive prompt, cwd, and agent — never a model. The harness owns model choice; Miwarang passes it through.
---
