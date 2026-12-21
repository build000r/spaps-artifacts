import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as esbuild from 'esbuild';
import { compile as compileTailwind } from 'tailwindcss';
import type { CompileDiagnostic, CompileResponse } from '../shared/types.js';

const require = createRequire(import.meta.url);

export const ALLOWED_ARTIFACT_IMPORTS = new Set<string>([
  'react',
  'react/jsx-runtime',
  'react-dom/client',
  'lucide-react',
]);

const MAX_SOURCE_BYTES = 250_000;
const VIRTUAL_ARTIFACT_FILENAME = path.resolve(process.cwd(), '__artifact_virtual__.tsx');
const VIRTUAL_ENTRY_ID = 'spaps-artifact-entry.tsx';
const VIRTUAL_USER_ID = 'spaps-artifact-user.tsx';

const ERROR_BOUNDARY_CLASSES = [
  'min-h-screen',
  'bg-stone-50',
  'text-stone-900',
  'flex',
  'items-center',
  'justify-center',
  'p-6',
  'font-sans',
  'max-w-lg',
  'w-full',
  'rounded-xl',
  'border',
  'border-rose-200',
  'bg-white',
  'p-5',
  'shadow-sm',
  'space-y-3',
  'text-sm',
  'font-semibold',
  'text-rose-800',
  'text-xs',
  'text-stone-600',
  'font-mono',
  'bg-rose-50',
  'p-3',
  'rounded-lg',
  'overflow-x-auto',
  'whitespace-pre-wrap',
];

const ENTRY_HARNESS_SOURCE = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import ArtifactDefault from '${VIRTUAL_USER_ID}';

interface BoundaryState {
  error: Error | null;
}

class ArtifactErrorBoundary extends React.Component<{ children: React.ReactNode }, BoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  render(): React.ReactNode {
    if (this.state.error) {
      return React.createElement(
        'div',
        { className: 'min-h-screen bg-stone-50 text-stone-900 flex items-center justify-center p-6 font-sans' },
        React.createElement(
          'div',
          { className: 'max-w-lg w-full rounded-xl border border-rose-200 bg-white p-5 shadow-sm space-y-3', role: 'alert' },
          React.createElement('div', { className: 'text-sm font-semibold text-rose-800' }, 'Artifact Runtime Error'),
          React.createElement('p', { className: 'text-xs text-stone-600' }, 'This interactive TypeScript artifact threw an error inside the isolated sandbox.'),
          React.createElement('pre', { className: 'text-xs font-mono bg-rose-50 text-rose-800 p-3 rounded-lg overflow-x-auto whitespace-pre-wrap' }, String(this.state.error.message || this.state.error))
        )
      );
    }
    return this.props.children;
  }
}

const mount = (): void => {
  const container = document.getElementById('root');
  if (!container) return;
  if (typeof ArtifactDefault !== 'function') {
    container.innerHTML = '<div style="padding:24px;font-family:system-ui,sans-serif;color:#9f1239;">Artifact default export must be a React component.</div>';
    return;
  }
  const root = createRoot(container);
  root.render(
    React.createElement(
      ArtifactErrorBoundary,
      null,
      React.createElement(ArtifactDefault as React.ComponentType)
    )
  );
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount);
} else {
  mount();
}
`;

// Cached TypeScript library SourceFiles and previous Program for fast incremental typechecks
const cachedLibSourceFiles = new Map<string, ts.SourceFile>();
let cachedPreviousProgram: ts.Program | undefined;

const ARTIFACT_TS_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  esModuleInterop: true,
  allowSyntheticDefaultImports: true,
  isolatedModules: true,
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
};

let tailwindCompilerPromise: Promise<Awaited<ReturnType<typeof compileTailwind>>> | null = null;

async function getTailwindCompiler(): Promise<Awaited<ReturnType<typeof compileTailwind>>> {
  if (!tailwindCompilerPromise) {
    tailwindCompilerPromise = (async () => {
      const indexPath = require.resolve('tailwindcss/index.css');
      const twDir = path.dirname(indexPath);
      const indexCss = fs.readFileSync(indexPath, 'utf8');
      return compileTailwind(indexCss, {
        loadStylesheet: async (id: string, base: string) => {
          const cleanId = id.endsWith('.css') ? id : `${id}.css`;
          const resolved = path.resolve(base || twDir, cleanId);
          return {
            path: resolved,
            base: path.dirname(resolved),
            content: fs.readFileSync(resolved, 'utf8'),
          };
        },
      });
    })();
  }
  return tailwindCompilerPromise;
}

function getLineAndColumn(sourceFile: ts.SourceFile, pos: number): { line: number; column: number } {
  const safePos = Math.max(0, Math.min(pos, sourceFile.text.length));
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(safePos);
  return { line: line + 1, column: character + 1 };
}

function checkDirectivesAndAst(sourceTsx: string): CompileDiagnostic[] {
  const diagnostics: CompileDiagnostic[] = [];

  // Reject @ts-nocheck bypasses anywhere in comments
  const lines = sourceTsx.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i] ?? '';
    const match = /@ts-nocheck\b/i.exec(lineText);
    if (match) {
      diagnostics.push({
        line: i + 1,
        column: match.index + 1,
        message: 'Directive "@ts-nocheck" is disallowed in artifacts.',
        category: 'semantic',
      });
    }
  }

  const sf = ts.createSourceFile(
    VIRTUAL_ARTIFACT_FILENAME,
    sourceTsx,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );

  let hasDefaultExport = false;

  const visit = (node: ts.Node): void => {
    // Check `import ... from '...'`
    if (ts.isImportDeclaration(node)) {
      if (ts.isStringLiteral(node.moduleSpecifier)) {
        const spec = node.moduleSpecifier.text;
        if (!ALLOWED_ARTIFACT_IMPORTS.has(spec)) {
          const loc = getLineAndColumn(sf, node.moduleSpecifier.getStart(sf));
          diagnostics.push({
            ...loc,
            message: `Disallowed import "${spec}". Allowed packages: ${Array.from(ALLOWED_ARTIFACT_IMPORTS).join(', ')}.`,
            category: 'import',
          });
        }
      }
    }

    // Check `export ... from '...'`
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      if (!ALLOWED_ARTIFACT_IMPORTS.has(spec)) {
        const loc = getLineAndColumn(sf, node.moduleSpecifier.getStart(sf));
        diagnostics.push({
          ...loc,
          message: `Disallowed re-export from "${spec}".`,
          category: 'import',
        });
      }
    }

    // Check dynamic `import(...)` and `require(...)`
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const loc = getLineAndColumn(sf, node.getStart(sf));
        diagnostics.push({
          ...loc,
          message: 'Dynamic import() is disallowed in sandboxed artifacts.',
          category: 'import',
        });
      } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        const loc = getLineAndColumn(sf, node.getStart(sf));
        diagnostics.push({
          ...loc,
          message: 'CommonJS require() is disallowed. Use static ES imports from allowed packages.',
          category: 'import',
        });
      }
    }

    // Check `import x = require(...)`
    if (ts.isImportEqualsDeclaration(node)) {
      const loc = getLineAndColumn(sf, node.getStart(sf));
      diagnostics.push({
        ...loc,
        message: 'import = require() is disallowed. Use static ES imports.',
        category: 'import',
      });
    }

    // Detect default export
    if (ts.isExportAssignment(node) && !node.isExportEquals) {
      hasDefaultExport = true;
    } else if (ts.canHaveModifiers(node)) {
      const mods = ts.getModifiers(node);
      if (
        mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) &&
        mods?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
      ) {
        hasDefaultExport = true;
      }
    } else if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)) {
      for (const el of node.exportClause.elements) {
        if (el.name.text === 'default') {
          hasDefaultExport = true;
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);

  if (!hasDefaultExport) {
    diagnostics.push({
      line: 1,
      column: 1,
      message: 'Artifact must export a default React component (e.g., `export default function App() { ... }`).',
      category: 'semantic',
    });
  }

  return diagnostics;
}

function runTypeScriptDiagnostics(sourceTsx: string): CompileDiagnostic[] {
  const baseHost = ts.createCompilerHost(ARTIFACT_TS_OPTIONS, true);
  const artifactSourceFile = ts.createSourceFile(
    VIRTUAL_ARTIFACT_FILENAME,
    sourceTsx,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );

  const normalizedVirtual = path.resolve(VIRTUAL_ARTIFACT_FILENAME);

  const host: ts.CompilerHost = {
    ...baseHost,
    fileExists: (fileName: string) =>
      path.resolve(fileName) === normalizedVirtual || baseHost.fileExists(fileName),
    readFile: (fileName: string) =>
      path.resolve(fileName) === normalizedVirtual ? sourceTsx : baseHost.readFile(fileName),
    getSourceFile: (
      fileName: string,
      languageVersionOrOptions: ts.ScriptTarget | ts.CreateSourceFileOptions,
      onError?: (message: string) => void,
      shouldCreateNewSourceFile?: boolean,
    ) => {
      const resolved = path.resolve(fileName);
      if (resolved === normalizedVirtual) {
        return artifactSourceFile;
      }
      if (!shouldCreateNewSourceFile) {
        const cached = cachedLibSourceFiles.get(resolved);
        if (cached) return cached;
      }
      const loaded = baseHost.getSourceFile(
        fileName,
        languageVersionOrOptions,
        onError,
        shouldCreateNewSourceFile,
      );
      if (loaded) {
        cachedLibSourceFiles.set(resolved, loaded);
      }
      return loaded;
    },
    writeFile: () => {
      // noEmit
    },
  };

  const program = ts.createProgram(
    [VIRTUAL_ARTIFACT_FILENAME],
    ARTIFACT_TS_OPTIONS,
    host,
    cachedPreviousProgram,
  );
  cachedPreviousProgram = program;

  const targetFile = program.getSourceFile(VIRTUAL_ARTIFACT_FILENAME);
  if (!targetFile) {
    return [{ line: 1, column: 1, message: 'Unable to parse artifact source.', category: 'syntax' }];
  }

  const syntactic = program.getSyntacticDiagnostics(targetFile);
  const semantic = syntactic.length === 0 ? program.getSemanticDiagnostics(targetFile) : [];
  const all = [...syntactic, ...semantic];

  return all.map((diag) => {
    const start = diag.start ?? 0;
    const loc = diag.file ? getLineAndColumn(diag.file, start) : { line: 1, column: 1 };
    const message = ts.flattenDiagnosticMessageText(diag.messageText, '\n');
    return {
      ...loc,
      message,
      category: syntactic.includes(diag as ts.DiagnosticWithLocation) ? 'syntax' : 'semantic',
    };
  });
}

function extractCssCandidates(sourceTsx: string): string[] {
  const candidates = new Set<string>(ERROR_BOUNDARY_CLASSES);
  // Split broadly across code delimiters while keeping Tailwind syntax tokens (brackets, slashes, colons, #, %, dots, dashes)
  const rawTokens = sourceTsx.split(/[\s"'`<>={}();,]+/);
  for (const token of rawTokens) {
    if (!token || token.length > 100) continue;
    // Strip leading/trailing template interpolation remnants
    const cleaned = token.replace(/^\$\{/, '').replace(/\}$/, '');
    if (cleaned) {
      candidates.add(cleaned);
    }
  }
  return Array.from(candidates);
}

function createAllowlistPlugin(sourceTsx: string): esbuild.Plugin {
  return {
    name: 'spaps-artifact-import-allowlist',
    setup(build) {
      build.onResolve({ filter: /^spaps-artifact-entry\.tsx$/ }, () => ({
        path: VIRTUAL_ENTRY_ID,
        namespace: 'spaps-virtual',
      }));

      build.onResolve({ filter: /^spaps-artifact-user\.tsx$/ }, () => ({
        path: VIRTUAL_USER_ID,
        namespace: 'spaps-virtual',
      }));

      // Enforce strict allowlist on ALL imports originating from the user artifact
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.importer === VIRTUAL_USER_ID || args.importer === VIRTUAL_ENTRY_ID) {
          if (args.path === VIRTUAL_USER_ID || args.path === VIRTUAL_ENTRY_ID) {
            return { path: args.path, namespace: 'spaps-virtual' };
          }
          if (!ALLOWED_ARTIFACT_IMPORTS.has(args.path)) {
            return {
              errors: [
                {
                  text: `Disallowed import "${args.path}". Only react, react/jsx-runtime, react-dom/client, and lucide-react are permitted.`,
                },
              ],
            };
          }
          const resolved = await build.resolve(args.path, {
            resolveDir: process.cwd(),
            kind: args.kind,
          });
          if (resolved.errors.length > 0) {
            return { errors: resolved.errors };
          }
          return { path: resolved.path, namespace: 'file' };
        }
        return null;
      });

      build.onLoad({ filter: /.*/, namespace: 'spaps-virtual' }, (args) => {
        if (args.path === VIRTUAL_ENTRY_ID) {
          return {
            contents: ENTRY_HARNESS_SOURCE,
            loader: 'tsx',
            resolveDir: process.cwd(),
          };
        }
        if (args.path === VIRTUAL_USER_ID) {
          return {
            contents: sourceTsx,
            loader: 'tsx',
            resolveDir: process.cwd(),
          };
        }
        return null;
      });
    },
  };
}

export async function compileArtifactTsx(sourceTsx: string): Promise<CompileResponse> {
  if (typeof sourceTsx !== 'string' || sourceTsx.trim().length === 0) {
    return {
      ok: false,
      diagnostics: [
        {
          line: 1,
          column: 1,
          message: 'Artifact TypeScript source cannot be empty.',
          category: 'syntax',
        },
      ],
    };
  }

  if (Buffer.byteLength(sourceTsx, 'utf8') > MAX_SOURCE_BYTES) {
    return {
      ok: false,
      diagnostics: [
        {
          line: 1,
          column: 1,
          message: `Artifact source exceeds maximum size (${MAX_SOURCE_BYTES} bytes).`,
          category: 'semantic',
        },
      ],
    };
  }

  // 1. AST & directive validation (import allowlist, default export, no @ts-nocheck)
  const astDiagnostics = checkDirectivesAndAst(sourceTsx);

  // 2. TypeScript syntactic + semantic check
  const tsDiagnostics = runTypeScriptDiagnostics(sourceTsx);

  const combined = [...astDiagnostics, ...tsDiagnostics];
  if (combined.length > 0) {
    return { ok: false, diagnostics: combined };
  }

  // 3. Bundle with esbuild (offline local node_modules, strict import allowlist)
  try {
    const result = await esbuild.build({
      entryPoints: [VIRTUAL_ENTRY_ID],
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
      target: ['es2022'],
      jsx: 'automatic',
      minify: true,
      define: {
        'process.env.NODE_ENV': '"production"',
      },
      plugins: [createAllowlistPlugin(sourceTsx)],
      logLevel: 'silent',
    });

    const outputFile = result.outputFiles?.[0];
    if (!outputFile) {
      return {
        ok: false,
        diagnostics: [
          {
            line: 1,
            column: 1,
            message: 'Bundler produced no JavaScript output.',
            category: 'bundle',
          },
        ],
      };
    }

    // 4. Generate offline utility CSS using local Tailwind CSS v4
    const tw = await getTailwindCompiler();
    const candidates = extractCssCandidates(sourceTsx);
    const compiledCss = tw.build(candidates);

    return {
      ok: true,
      compiledJs: outputFile.text,
      compiledCss,
    };
  } catch (err) {
    const esbuildErr = err as { errors?: Array<{ text: string; location?: { line: number; column: number } | null }> };
    if (Array.isArray(esbuildErr.errors) && esbuildErr.errors.length > 0) {
      return {
        ok: false,
        diagnostics: esbuildErr.errors.map((e) => ({
          line: e.location?.line ?? 1,
          column: (e.location?.column ?? 0) + 1,
          message: e.text,
          category: 'bundle' as const,
        })),
      };
    }
    return {
      ok: false,
      diagnostics: [
        {
          line: 1,
          column: 1,
          message: err instanceof Error ? err.message : 'Unexpected compilation failure.',
          category: 'bundle',
        },
      ],
    };
  }
}
