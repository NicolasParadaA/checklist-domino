import path from 'node:path'

const RELATIVE_IMPORT = /^\.\.?(?:\/|$)/
const CODE_EXTENSION = /\.(?:d\.)?[cm]?[jt]sx?$/
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/
const SDK_IMPORT_PATTERN = '^@supabase/supabase-js(?:/|$)'
const PURE_FORBIDDEN_PATTERN =
  '^(?:react|react-dom|primereact|react-router)(?:/|$)|^@supabase/supabase-js(?:/|$)'

function toPosix(value) {
  return value.replaceAll('\\', '/')
}

function srcRelative(filename) {
  const normalized = toPosix(filename)
  const marker = '/src/'
  const index = normalized.lastIndexOf(marker)
  if (index !== -1) return normalized.slice(index + 1)
  if (normalized.startsWith('src/')) return normalized
  return null
}

function resolveRelative(srcPath, source) {
  const joined = path.posix.normalize(path.posix.join(path.posix.dirname(srcPath), source))
  let target = joined.replace(/\/+$/, '')
  if (CODE_EXTENSION.test(target)) target = target.replace(CODE_EXTENSION, '')
  return target.replace(/\/+$/, '')
}

function isWithin(target, directory) {
  return target === directory || target.startsWith(`${directory}/`)
}

function featureName(srcPath) {
  const match = /^src\/features\/([^/]+)\//.exec(srcPath)
  return match ? match[1] : null
}

function featureTargetInfo(target) {
  const match = /^src\/features\/([^/]+)(?:\/(.*))?$/.exec(target)
  if (!match) return null
  return { name: match[1], rest: match[2] ?? '' }
}

function isPublicFeatureTarget(target) {
  const info = featureTargetInfo(target)
  return Boolean(info) && (info.rest === '' || info.rest === 'index')
}

function isApiOrInfrastructureTarget(target) {
  return (
    /^src\/features\/[^/]+\/api(?:\/|$)/.test(target) ||
    isWithin(target, 'src/shared/infrastructure')
  )
}

function isPureSource(srcPath) {
  return (
    /^src\/features\/[^/]+\/model\//.test(srcPath) ||
    /^src\/shared\/kernel\//.test(srcPath)
  )
}

function isPresentationSource(srcPath) {
  if (/^src\/features\/[^/]+\/(?:components|hooks)\//.test(srcPath)) return true
  return /^src\/app\//.test(srcPath) && !/^src\/app\/services\//.test(srcPath)
}

function isTypeOnlyImport(node) {
  if (node.importKind === 'type') return true
  return (
    node.specifiers.length > 0 &&
    node.specifiers.every((specifier) => specifier.importKind === 'type')
  )
}

function isTypeOnlyExport(node) {
  if (node.exportKind === 'type') return true
  return (
    node.specifiers.length > 0 &&
    node.specifiers.every((specifier) => specifier.exportKind === 'type')
  )
}

const boundaryRule = {
  meta: {
    type: 'problem',
    docs: { description: 'PREVEO feature-first import boundaries' },
    schema: [],
    messages: {
      sharedToFeature: "shared no puede importar features: '{{source}}'.",
      sharedToApp: "shared no puede importar app: '{{source}}'.",
      featureToApp: "Una feature no puede importar app: '{{source}}'.",
      featureDeepImport:
        "Una feature solo puede importar la API pública (index) de otra feature: '{{source}}'.",
      appDeepImport:
        "app solo puede importar la API pública (index) de cada feature: '{{source}}'.",
    },
  },
  create(context) {
    const srcPath = srcRelative(context.filename)
    if (!srcPath || !srcPath.startsWith('src/')) return {}

    function checkBoundary(node, source) {
      if (!RELATIVE_IMPORT.test(source)) return
      const target = resolveRelative(srcPath, source)

      if (srcPath.startsWith('src/shared/')) {
        if (isWithin(target, 'src/features')) {
          context.report({ node, messageId: 'sharedToFeature', data: { source } })
        } else if (isWithin(target, 'src/app')) {
          context.report({ node, messageId: 'sharedToApp', data: { source } })
        }
        return
      }

      const sourceFeature = featureName(srcPath)
      if (sourceFeature) {
        if (isWithin(target, 'src/app')) {
          context.report({ node, messageId: 'featureToApp', data: { source } })
          return
        }
        const targetFeature = featureTargetInfo(target)
        if (target === 'src/features') {
          context.report({ node, messageId: 'featureDeepImport', data: { source } })
        } else if (
          targetFeature &&
          targetFeature.name !== sourceFeature &&
          !isPublicFeatureTarget(target)
        ) {
          context.report({ node, messageId: 'featureDeepImport', data: { source } })
        }
        return
      }

      if (srcPath.startsWith('src/app/')) {
        if (isWithin(target, 'src/features') && !isPublicFeatureTarget(target)) {
          context.report({ node, messageId: 'appDeepImport', data: { source } })
        }
      }
    }

    function inspect(sourceNode, source) {
      if (typeof source !== 'string') return
      checkBoundary(sourceNode, source)
    }

    return {
      ImportDeclaration(node) {
        inspect(node.source, node.source.value)
      },
      ExportNamedDeclaration(node) {
        if (node.source) inspect(node.source, node.source.value)
      },
      ExportAllDeclaration(node) {
        inspect(node.source, node.source.value)
      },
      ImportExpression(node) {
        if (
          node.source &&
          node.source.type === 'Literal' &&
          typeof node.source.value === 'string'
        ) {
          inspect(node.source, node.source.value)
        }
      },
    }
  },
}

const layerRule = {
  meta: {
    type: 'problem',
    docs: { description: 'PREVEO pure and presentation runtime dependency boundaries' },
    schema: [],
    messages: {
      pureRuntime:
        "model/kernel debe ser puro: importa valores solo de su capa pura o usa `import type` para DTOs ('{{source}}').",
      presentationRuntime:
        "components/hooks no deben importar valores runtime de api/infrastructure; importa tipos con `import type` ('{{source}}').",
    },
  },
  create(context) {
    const srcPath = srcRelative(context.filename)
    if (!srcPath || !srcPath.startsWith('src/') || TEST_FILE.test(srcPath)) return {}

    const pure = isPureSource(srcPath)
    const presentation = isPresentationSource(srcPath)
    if (!pure && !presentation) return {}

    const sourceFeature = featureName(srcPath)
    const sourceModel = sourceFeature ? `src/features/${sourceFeature}/model` : null

    function isAllowedPureRuntimeTarget(target) {
      if (srcPath.startsWith('src/shared/kernel/')) {
        return isWithin(target, 'src/shared/kernel')
      }
      if (!sourceModel) return false
      return isWithin(target, sourceModel) || isWithin(target, 'src/shared/kernel')
    }

    function inspect(sourceNode, source, typeOnly) {
      if (typeof source !== 'string' || !RELATIVE_IMPORT.test(source)) return
      const target = resolveRelative(srcPath, source)

      if (pure && !typeOnly && !isAllowedPureRuntimeTarget(target)) {
        context.report({ node: sourceNode, messageId: 'pureRuntime', data: { source } })
        return
      }
      if (presentation && !typeOnly && isApiOrInfrastructureTarget(target)) {
        context.report({ node: sourceNode, messageId: 'presentationRuntime', data: { source } })
      }
    }

    return {
      ImportDeclaration(node) {
        inspect(node.source, node.source.value, isTypeOnlyImport(node))
      },
      ExportNamedDeclaration(node) {
        if (node.source) {
          inspect(node.source, node.source.value, isTypeOnlyExport(node))
        }
      },
      ExportAllDeclaration(node) {
        inspect(node.source, node.source.value, node.exportKind === 'type')
      },
      ImportExpression(node) {
        if (
          node.source &&
          node.source.type === 'Literal' &&
          typeof node.source.value === 'string'
        ) {
          inspect(node.source, node.source.value, false)
        }
      },
    }
  },
}

const architecturePlugin = {
  rules: {
    boundaries: boundaryRule,
    layers: layerRule,
  },
}

export default [
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { architecture: architecturePlugin },
    rules: {
      'architecture/boundaries': 'error',
      'architecture/layers': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ExportAllDeclaration',
          message: 'No uses `export *` en barriles; expón contratos nombrados.',
        },
      ],
    },
  },
  {
    files: [
      'src/app/**/*.{ts,tsx}',
      'src/features/*/components/**/*.{ts,tsx}',
      'src/features/*/hooks/**/*.{ts,tsx}',
    ],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: SDK_IMPORT_PATTERN,
              message: 'La capa de presentación no puede importar el SDK de Supabase.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'src/features/*/model/**/*.{ts,tsx}',
      'src/shared/kernel/**/*.{ts,tsx}',
    ],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: PURE_FORBIDDEN_PATTERN,
              message:
                'La capa pura model/kernel no puede importar React, librerías de UI ni el SDK de Supabase.',
            },
          ],
        },
      ],
    },
  },
]
