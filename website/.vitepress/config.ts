import { defineConfig } from "vitepress";

export default defineConfig({
  srcDir: "src",
  lang: "en-US",
  title: "Miwarang Delegate",
  description:
    "Unified, prompt-driven delegation across configured coding-agent harnesses — OpenCode CLI, Command Code, Koma, or any command-line agent.",
  base: "/miwarang/",
  head: [["link", { rel: "icon", href: "/miwarang/favicon.ico" }]],
  themeConfig: {
    nav: [
      { text: "Guide", link: "/guide/introduction", activeMatch: "/guide/" },
      {
        text: "Reference",
        activeMatch: "/reference/",
        items: [
          { text: "Configuration", link: "/reference/configuration" },
          { text: "Tools", link: "/reference/tools" },
          { text: "Lifecycle & Troubleshooting", link: "/reference/lifecycle" },
        ],
      },
      { text: "Releases", link: "/releases/" },
      { text: "Contributing", link: "/contributing" },
    ],
    sidebar: {
      "/guide/": [
        {
          text: "Guide",
          items: [
            { text: "Introduction", link: "/guide/introduction" },
            { text: "Install", link: "/guide/install" },
            { text: "How delegation works", link: "/guide/quickstart" },
            { text: "MCP server", link: "/guide/mcp-server" },
            { text: "Agent skill", link: "/guide/skill" },
            { text: "Editing the config (TUI)", link: "/guide/config-tui" },
            { text: "From claude-delegator", link: "/guide/from-claude-delegator" },
          ],
        },
      ],
      "/reference/": [
        {
          text: "Reference",
          items: [
            { text: "Configuration", link: "/reference/configuration" },
            { text: "Tools", link: "/reference/tools" },
            { text: "Lifecycle & Troubleshooting", link: "/reference/lifecycle" },
          ],
        },
      ],
    },
    socialLinks: [
      { icon: "github", link: "https://github.com/itokun99/miwarang" },
    ],
    search: {
      provider: "local",
    },
    outline: [2, 3],
    docFooter: {
      prev: "Previous",
      next: "Next",
    },
    footer: {
      message:
        "Released under the MIT License.",
      copyright: "Copyright © 2026 itokun99",
    },
  },
});
