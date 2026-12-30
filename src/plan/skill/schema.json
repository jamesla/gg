{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "PlanFixes",
  "description": "Fixes suggested by plan. An empty array means PASS.",
  "type": "array",
  "items": {
    "type": "object",
    "additionalProperties": false,
    "required": ["specFile", "specNumber", "suggestedFix"],
    "properties": {
      "specFile": { "type": "string", "pattern": "^specs/.+\\.md$" },
      "specNumber": { "type": "string", "pattern": "^[0-9]+(\\.[0-9]+)*$" },
      "suggestedFix": {
        "description": "The line to replace the item with, or several lines, one per item, to replace it with several items. Empty to delete the item.",
        "type": "string"
      },
      "specPath": {
        "description": "The headings and parent items the item sits under, joined with ' > '. Needed when the file repeats the number.",
        "type": "string"
      }
    }
  }
}
