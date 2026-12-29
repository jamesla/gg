{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Lock file",
  "type": "object",
  "properties": {
    "specs": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "specFile": { "type": "string" },
          "specPath": { "type": "string" },
          "specNumber": { "type": "string" },
          "specHash": { "type": "string" },
          "appliedHash": { "type": "string" }
        },
        "required": ["specFile", "specPath", "specNumber", "specHash"],
        "additionalProperties": false
      }
    }
  },
  "required": ["specs"],
  "additionalProperties": false
}

