import fs from 'fs';
import path from 'path';
import { ENV } from '../../config/env';

interface TypeRef {
  kind: string;
  name: string | null;
  ofType: TypeRef | null;
}
interface Field {
  name: string;
  args: { name: string; type: TypeRef }[];
  type: TypeRef;
}
interface FullType {
  kind: string;
  name: string;
  fields: Field[] | null;
  inputFields: { name: string; type: TypeRef }[] | null;
  enumValues: { name: string }[] | null;
}

export const INTROSPECTION_QUERY = `query Introspection { __schema {
  queryType { name } mutationType { name }
  types { kind name
    fields(includeDeprecated: true) { name args { name type { ...T } } type { ...T } }
    inputFields { name type { ...T } }
    enumValues(includeDeprecated: true) { name } } } }
fragment T on __Type { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } } }`;

/**
 * Schema-aware query builder. Operations are generated from the live GraphQL schema, so tests
 * only name the operation and its arguments – selection sets never go stale. The cached schema
 * is also the baseline for contract-drift detection.
 */
export class GraphQLSchema {
  private types = new Map<string, FullType>();
  private queryType = 'Query';
  private mutationType = 'Mutation';
  /** "Type.field" entries never selected (fields the server fails to resolve). */
  readonly excluded = new Set<string>();

  constructor(raw: any) {
    const s = raw.__schema ?? raw.data?.__schema;
    for (const t of s.types) this.types.set(t.name, t);
    this.queryType = s.queryType?.name ?? 'Query';
    this.mutationType = s.mutationType?.name ?? 'Mutation';
  }

  static cached(maxAgeHours = 24): GraphQLSchema | undefined {
    const f = ENV.paths.schemaCache;
    if (!fs.existsSync(f)) return undefined;
    if (Date.now() - fs.statSync(f).mtimeMs > maxAgeHours * 3_600_000) return undefined;
    return new GraphQLSchema(JSON.parse(fs.readFileSync(f, 'utf8')));
  }

  static save(raw: any) {
    fs.mkdirSync(path.dirname(ENV.paths.schemaCache), { recursive: true });
    fs.writeFileSync(ENV.paths.schemaCache, JSON.stringify(raw));
  }

  static typeString(t: TypeRef): string {
    if (t.kind === 'NON_NULL') return `${GraphQLSchema.typeString(t.ofType!)}!`;
    if (t.kind === 'LIST') return `[${GraphQLSchema.typeString(t.ofType!)}]`;
    return t.name!;
  }

  static named(t: TypeRef): string {
    return t.ofType ? GraphQLSchema.named(t.ofType) : t.name!;
  }

  field(kind: 'query' | 'mutation', name: string): Field {
    const root = this.types.get(kind === 'query' ? this.queryType : this.mutationType);
    const f = root?.fields?.find((x) => x.name === name);
    if (!f) throw new Error(`GraphQL ${kind} "${name}" does not exist in the schema (renamed or removed?)`);
    return f;
  }

  type(name: string) {
    return this.types.get(name);
  }

  /** Scalar/enum fields recursively to `depth`, skipping fields that require arguments. */
  selection(typeName: string, depth: number, seen: string[] = []): string {
    const t = this.types.get(typeName);
    if (!t || !t.fields) return '';
    const parts: string[] = [];
    for (const f of t.fields) {
      if (f.args?.some((a) => a.type.kind === 'NON_NULL') || this.excluded.has(`${typeName}.${f.name}`)) continue;
      const inner = this.types.get(GraphQLSchema.named(f.type));
      if (!inner || inner.kind === 'SCALAR' || inner.kind === 'ENUM') parts.push(f.name);
      else if ((inner.kind === 'OBJECT' || inner.kind === 'INTERFACE') && depth > 0 && !seen.includes(inner.name)) {
        const sub = this.selection(inner.name, depth - 1, [...seen, typeName]);
        if (sub) parts.push(`${f.name} { ${sub} }`);
      }
    }
    return parts.join(' ');
  }

  build(kind: 'query' | 'mutation', name: string, args: Record<string, unknown>, depth = 3, select?: string) {
    const f = this.field(kind, name);
    const used = f.args.filter((a) => args[a.name] !== undefined);
    const missing = f.args.filter((a) => a.type.kind === 'NON_NULL' && args[a.name] === undefined);
    if (missing.length) throw new Error(`${name}: missing required args ${missing.map((a) => a.name).join(', ')}`);
    const unknown = Object.keys(args).filter((k) => !f.args.some((a) => a.name === k));
    if (unknown.length) throw new Error(`${name}: unknown args ${unknown.join(', ')}`);
    const decl = used.map((a) => `$${a.name}: ${GraphQLSchema.typeString(a.type)}`).join(', ');
    const pass = used.map((a) => `${a.name}: $${a.name}`).join(', ');
    const sel = select ?? this.selection(GraphQLSchema.named(f.type), depth);
    const opName = name.charAt(0).toUpperCase() + name.slice(1);
    return `${kind} ${opName}${decl ? `(${decl})` : ''} { ${name}${pass ? `(${pass})` : ''}${sel ? ` { ${sel} }` : ''} }`;
  }

  /** Flattened signature of the given types (fields + types) for drift comparison. */
  contract(typeNames: string[]): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const n of typeNames) {
      const t = this.types.get(n);
      if (!t) {
        out[n] = ['<missing>'];
        continue;
      }
      out[n] = (t.fields ?? t.inputFields ?? [])
        .map((f) => `${f.name}:${GraphQLSchema.typeString(f.type)}`)
        .concat((t.enumValues ?? []).map((e) => e.name))
        .sort();
    }
    return out;
  }
}
