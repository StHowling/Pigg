// Implements only the JSON Schema keywords used by data.schema.json.
export function validateSchema(value, schema) {
  const errors = [];
  function visit(value, node, path) {
    if (node.$ref) {
      const target = node.$ref.split('/').slice(1).reduce((a, key) => a[key], schema);
      return visit(value, target, path);
    }
    if (node.enum && !node.enum.some(v => Object.is(v, value))) errors.push(`${path}: 不在允许值中`);
    if (node.type) {
      const types = Array.isArray(node.type) ? node.type : [node.type];
      const match = types.some(type => type === 'null' ? value === null : type === 'array' ? Array.isArray(value) : type === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value) : type === 'integer' ? Number.isInteger(value) : type === 'number' ? typeof value === 'number' && Number.isFinite(value) : typeof value === type);
      if (!match) {
        errors.push(`${path}: 类型应为 ${types.join('/')}`);
        return;
      }
    }
    if (value === null) return;
    if (typeof value === 'string') {
      if (node.minLength && value.trim().length < node.minLength) errors.push(`${path}: 内容过短`);
      if (node.pattern && !new RegExp(node.pattern).test(value)) errors.push(`${path}: 格式错误`);
    }
    if (typeof value === 'number' && node.minimum !== undefined && value < node.minimum) errors.push(`${path}: 必须至少为 ${node.minimum}`);
    if (typeof value === 'number' && node.maximum !== undefined && value > node.maximum) errors.push(`${path}: 不得大于 ${node.maximum}`);
    if (Array.isArray(value)) {
      if (node.minItems && value.length < node.minItems) errors.push(`${path}: 数组过短`);
      if (node.maxItems && value.length > node.maxItems) errors.push(`${path}: 数组过长`);
      if (node.items) value.forEach((v, i) => visit(v, node.items, `${path}[${i}]`));
    } else if (value && typeof value === 'object') {
      for (const key of node.required || []) if (!Object.hasOwn(value, key)) errors.push(`${path}.${key}: 必填`);
      for (const [key, rule] of Object.entries(node.properties || {})) if (Object.hasOwn(value, key)) visit(value[key], rule, `${path}.${key}`);
    }
  }
  visit(value, schema, '$');
  return errors;
}
