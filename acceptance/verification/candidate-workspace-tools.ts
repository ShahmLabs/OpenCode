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
  },
}
