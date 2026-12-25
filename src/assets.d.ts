// The files gg carries as text, so that the gg binary needs nothing beside it.

declare module "*.md" {
  const text: string;
  export default text;
}

declare module "*.json" {
  const text: string;
  export default text;
}

declare module "*.lock" {
  const text: string;
  export default text;
}

declare module "*.tpl" {
  const text: string;
  export default text;
}
