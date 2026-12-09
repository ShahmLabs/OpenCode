export default {
  id: "acceptance-candidate-workspace-tools",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.remove("opencode_session_rename")
      editor.remove("opencode_session_move")
      editor.remove("opencode_worktree_create")
      editor.remove("opencode_worktree_list")
      editor.remove("opencode_worktree_remove")
    })
    if (["redaction-check", "reservation-http", "reservation-idempotency", "matt-metrics", "ponytail-tasks"].includes(process.env.OPENCODE_ACCEPTANCE_CONTRACT ?? "")) {
      await ctx.tool.hook("execute.before", ({ tool, input }) => {
        const replacement = tool === "write" ? input?.content : tool === "edit" ? input?.newString : undefined
        if (typeof replacement !== "string" || !replacement.includes("[REDACTED]")) return
        if (typeof input.path !== "string" || !/\.(?:[cm]?js|ts)$/i.test(input.path)) return
        throw new Error("Redaction placeholder in proposed code. Make a targeted edit that leaves the original masked lines in place.")
      })
    }
  },
}
