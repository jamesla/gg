// The templates gg writes from, taken from the specs that define them and bundled into gg.
// spec: cli-init-init-1.1, cli-init-init-1.4, cli-scaffold-feature-feature-1.2
import claudeMd from "../../specs/cli/init/CLAUDE.md.tpl" with { type: "text" };
import specsMd from "../../specs/cli/init/specs.md.tpl" with { type: "text" };
import feature from "../../specs/cli/scaffold/feature/feature.tpl" with { type: "text" };

export const CLAUDE_MD: string = claudeMd;
export const SPECS_MD: string = specsMd;
export const FEATURE: string = feature;
