// Template files are imported as text.
declare module "*.tpl" {
  const text: string;
  export default text;
}
