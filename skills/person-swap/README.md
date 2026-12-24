# Person-replacement prompt skills

- `base.md` and the three scenario files are fixed method rules. They are loaded by the host harness and are not edited by the user.
- User-editable experience is stored in the plugin's **Editable experience** field and loaded after the fixed rules. It must not override the MiniMax-H3 format, reference assignments, target mapping, or preservation rules.
- The harness validates the generated six-section output and may ask the model to repair it once.
- Keep user-editable experience as preferences and additional domain notes, not as replacements for the fixed rules.
