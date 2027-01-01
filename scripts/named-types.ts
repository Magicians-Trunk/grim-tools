/**
 * A plugin of TypeDoc, for `vp run docs:reference`: the reference fails when a public signature names
 * a type of this package that nobody can import. TypeDoc's own check finds no such type behind an
 * alias that it writes out, or after an `extends`.
 */
import * as path from 'node:path';
import { Application } from 'typedoc';
import ts from 'typescript';

/** The declaration files of a package, by path, and those of its entries. */
export interface Declarations {
  files: ReadonlyMap<string, string>;
  entries: readonly string[];
}

/** A program over declaration files in memory alone, so another package's types are unknown to it. */
function programOf({ files, entries }: Declarations): ts.Program {
  const options: ts.CompilerOptions = {
    noLib: true,
    types: [],
    module: ts.ModuleKind.NodeNext,
    allowImportingTsExtensions: true,
    noEmit: true,
  };
  const host: ts.CompilerHost = {
    fileExists: (file) => files.has(file),
    readFile: (file) => files.get(file),
    getSourceFile: (file, language) => {
      const text = files.get(file);
      return text === undefined ? undefined : ts.createSourceFile(file, text, language);
    },
    getDefaultLibFileName: () => 'lib.d.ts',
    writeFile: () => {},
    getCurrentDirectory: () => '/',
    getCanonicalFileName: (file) => file,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
  };
  return ts.createProgram(entries, options, host);
}

/** The name in a node that names a type. The type of a constant, as in `typeof WIDTH`, names none. */
function typeNameIn(node: ts.Node): ts.Node | undefined {
  if (ts.isTypeReferenceNode(node)) {
    return node.typeName;
  }
  if (ts.isExpressionWithTypeArguments(node)) {
    return node.expression;
  }
  return ts.isImportTypeNode(node) && !node.isTypeOf ? node.qualifier : undefined;
}

/**
 * The types that a public signature names and no entry exports, each with the exports that name it,
 * such as `Place, in move and Moved`.
 */
export function typesNotExported(declarations: Declarations): string[] {
  const program = programOf(declarations);
  const checker = program.getTypeChecker();
  const real = (symbol: ts.Symbol) =>
    symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  const exported = new Set(
    declarations.entries.flatMap((entry) =>
      checker
        .getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(entry)!)!)
        .map(real),
    ),
  );
  const namedBy = new Map<ts.Symbol, Set<string>>();
  const visit = (node: ts.Node, by: string): void => {
    const name = typeNameIn(node);
    const symbol = name && checker.getSymbolAtLocation(name);
    const type = symbol && real(symbol);
    // A type of another package has no declaration here.
    if (type?.declarations && !(type.flags & ts.SymbolFlags.TypeParameter) && !exported.has(type)) {
      namedBy.set(type, (namedBy.get(type) ?? new Set()).add(by));
    }
    ts.forEachChild(node, (child) => visit(child, by));
  };
  for (const symbol of exported) {
    symbol.declarations?.forEach((declaration) => visit(declaration, symbol.name));
  }
  return [...namedBy].map(([type, by]) => `${type.name}, in ${[...by].join(' and ')}`);
}

/**
 * The declaration files of the sources of `program`, with those of the source files `entries`. A
 * program of TypeDoc writes no file, so a second one, on the same sources, gives them.
 */
export function declarationsOf(program: ts.Program, entries: readonly string[]): Declarations {
  const options = { ...program.getCompilerOptions(), noEmit: false, declaration: true };
  const files = new Map<string, string>();
  const built = new Map<string, string>();
  ts.createProgram(program.getRootFileNames(), options, undefined, program).emit(
    undefined,
    (file, text, _mark, _onError, sources) => {
      const at = path.resolve(file);
      files.set(at, text);
      sources?.forEach(({ fileName }) => built.set(path.resolve(fileName), at));
    },
    undefined,
    true,
  );
  return { files, entries: entries.map((entry) => built.get(path.resolve(entry))!) };
}

/** Adds the check to TypeDoc's own checks of the reference. */
export function load(app: Application): void {
  app.on(Application.EVENT_VALIDATE_PROJECT, () => {
    const entries = app.getEntryPoints()!;
    const files = entries.map(({ sourceFile }) => sourceFile.fileName);
    for (const type of typesNotExported(declarationsOf(entries[0]!.program, files))) {
      app.logger.validationWarning(
        `A public signature names a type that no entry exports: ${type}`,
      );
    }
  });
}
