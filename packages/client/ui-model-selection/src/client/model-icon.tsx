/** Bundled AI brand icons resolved from model ids and names. */
import { IconDataOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './ModelBrandIcon.module.css'

/** Vendor prefixes in model ids mapped to bundled icon slugs; keep in sync with `ModelBrandIcon.module.css`. */
const VENDOR_ICON_SLUGS: Readonly<Record<string, string>> = {
  'anthropic': 'claude',
  'openai': 'openai',
  'google': 'gemini',
  'deepseek': 'deepseek',
  'qwen': 'qwen',
  'z-ai': 'zai',
  'zai': 'zai',
  'x-ai': 'xai',
  'xai': 'xai',
  'mistralai': 'mistral',
  'mistral': 'mistral',
  'moonshotai': 'moonshot',
  'moonshot': 'moonshot',
  'meta-llama': 'meta',
  'meta': 'meta',
  'minimax': 'minimax',
  'microsoft': 'microsoft',
  'cohere': 'cohere',
  'perplexity': 'perplexity',
  'nvidia': 'nvidia',
  'stepfun': 'stepfun',
  'xiaomi': 'xiaomi',
  'bytedance': 'bytedance',
  'bytedance-seed': 'bytedance',
  'prime-intellect': 'primeintellect',
  'ibm-granite': 'ibm',
  'rekaai': 'reka',
  'aion-labs': 'aionlabs',
  'typesafe': 'typesafeai',
  'arcee': 'arcee',
  'arcee-ai': 'arcee',
  'thinkingmachines': 'thinkingmachines',
  'inclusionai': 'inclusionai',
  'baidu': 'baidu',
  'amazon': 'amazon',
  'tencent': 'tencent',
  'liquid': 'liquid',
  'upstage': 'upstage',
  'nousresearch': 'nousresearch',
  'morph': 'morph',
  'perceptron': 'perceptron',
  'relace': 'relace',
  'reflection': 'reflection',
  'fireworks': 'fireworks',
  'writer': 'writer',
  'inference-net': 'inferencenet',
  'prism-ml': 'prismml',
  'particle-ai': 'particleai',
  'radixark': 'radixark',
  'juice': 'juice',
  'elorian': 'elorian',
  'nex-agi': 'nexagi',
  'motif-technologies': 'motiftechnologies',
  'kt': 'kt',
  'recursive': 'recursive',
  'ricursiveai': 'ricursiveai',
  'cognitivecomputations': 'cognitivecomputations',
  'ai21': 'ai21',
  'inception': 'inception',
  'aws': 'aws',
}

/** Sub-brand overrides by model id fragment, checked before the vendor prefix. */
const MODEL_ICON_SLUG_OVERRIDES: readonly { readonly pattern: RegExp; readonly slug: string }[] = [
  { pattern: /(?:^|\/)(?:baidu\/)?ernie(?:\b|[-_.])/i, slug: 'wenxin' },
  { pattern: /(?:^|\/)(?:google\/)?gemma(?:\b|[-_.])/i, slug: 'gemma' },
  { pattern: /(?:^|\/)(?:amazon\/)?nova(?:\b|[-_.])/i, slug: 'nova' },
  { pattern: /(?:^|\/)(?:tencent\/)?(?:hunyuan|hy\d|hy-)/i, slug: 'hunyuan' },
  { pattern: /(?:^|\/)(?:moonshotai\/)?kimi(?:\b|[-_.])/i, slug: 'kimi' },
  { pattern: /(?:^|\/)(?:x-ai\/)?grok(?:\b|[-_.])/i, slug: 'grok' },
  { pattern: /(?:^|\/)(?:inclusionai\/)?lingsante/i, slug: 'inclusionai' },
  { pattern: /(?:^|\/)(?:inclusionai\/)?ling(?:\b|[-_.])/i, slug: 'ling' },
]

/** Name rules for models without a vendor prefix (first-party, BYOK, or agent-host ids). */
const LOBE_MODEL_ICON_RULES: readonly { readonly pattern: RegExp; readonly slug: string }[] = [
  { pattern: /(?:^|[/\s])(?:baidu\/)?ernie(?:\b|[-_.])/i, slug: 'wenxin' },
  { pattern: /\b(chatglm|zhipu)\b/i, slug: 'zhipu' },
  { pattern: /\b(glm|z-ai|z\.ai)\b/i, slug: 'zai' },
  { pattern: /\bdeepseek\b/i, slug: 'deepseek' },
  { pattern: /\b(?:qwen|qwq)\d*\b|alibaba/i, slug: 'qwen' },
  { pattern: /\b(google|gemini)\b/i, slug: 'gemini' },
  { pattern: /\bgemma\b/i, slug: 'gemma' },
  { pattern: /\b(claude|anthropic)\b/i, slug: 'claude' },
  { pattern: /\b(gpt|chatgpt|codex|o[134])\b|openai/i, slug: 'openai' },
  { pattern: /\bgrok\b/i, slug: 'grok' },
  { pattern: /\bxai\b|x-ai|spacexsi/i, slug: 'xai' },
  { pattern: /\bkimi\b/i, slug: 'kimi' },
  { pattern: /\bmoonshot\b/i, slug: 'moonshot' },
  { pattern: /\b(microsoft|phi|mai)\b/i, slug: 'microsoft' },
  { pattern: /\b(llama|meta)\b/i, slug: 'meta' },
  { pattern: /\b(mistral|mixtral|codestral|devstral|pixtral)\b/i, slug: 'mistral' },
  { pattern: /\b(cohere|command)\b/i, slug: 'cohere' },
  { pattern: /\b(perplexity|sonar)\b/i, slug: 'perplexity' },
  { pattern: /\bminimax\b/i, slug: 'minimax' },
  { pattern: /\b(xiaomi|mimo)\b/i, slug: 'xiaomi' },
  { pattern: /\bdoubao\b/i, slug: 'doubao' },
  { pattern: /\b(bytedance|seed)\b/i, slug: 'bytedance' },
  { pattern: /\b(nvidia|nemotron)\b/i, slug: 'nvidia' },
  { pattern: /\b(stepfun|step-)/i, slug: 'stepfun' },
  { pattern: /\b(tencent|hunyuan|hy\d)\b/i, slug: 'tencent' },
  { pattern: /\b(amazon|nova|bedrock)\b/i, slug: 'amazon' },
  { pattern: /\b(arcee)\b/i, slug: 'arcee' },
  { pattern: /\b(thinking\s*machines|inkling)\b/i, slug: 'thinkingmachines' },
  { pattern: /\b(prime\s*intellect|intellect)\b/i, slug: 'primeintellect' },
  { pattern: /\b(inclusion\s*ai|inclusionai|ling)\b/i, slug: 'inclusionai' },
  { pattern: /\b(liquid|lfm)\b/i, slug: 'liquid' },
  { pattern: /\b(upstage|solar[-\s](?:mini|pro))\b/i, slug: 'upstage' },
  { pattern: /\b(nous|hermes)\b/i, slug: 'nousresearch' },
  { pattern: /\bmorph\b/i, slug: 'morph' },
  { pattern: /\bperceptron\b/i, slug: 'perceptron' },
  { pattern: /\brelace\b/i, slug: 'relace' },
  { pattern: /\breflection\b/i, slug: 'reflection' },
  { pattern: /\bfireworks\b/i, slug: 'fireworks' },
  { pattern: /\b(reka|rekaai)\b/i, slug: 'reka' },
  { pattern: /\b(ibm|granite)\b/i, slug: 'ibm' },
  { pattern: /\b(typesafe|jev-router)\b/i, slug: 'typesafeai' },
  { pattern: /\b(ai21|jamba)\b/i, slug: 'ai21' },
  { pattern: /\b(aion|aionlabs)\b/i, slug: 'aionlabs' },
  { pattern: /\b(inception|mercury)\b/i, slug: 'inception' },
]

/** Strip agent-host qualifiers and OpenRouter's `~` latest-alias marker from a model id. */
function stripModelIdQualifiers(id: string): string {
  return id.replace(/^@[^=]+=/, '').replace(/^~+/, '')
}

/** Lowercased vendor segment before the first slash, or undefined for unnamespaced ids. */
function vendorPrefix(id: string): string | undefined {
  const slash = id.indexOf('/')
  return slash > 0 ? id.slice(0, slash).toLowerCase() : undefined
}

/**
 * Resolve the bundled icon slug for a model.
 * @param modelId - provider-owned model id, optionally namespaced by vendor.
 * @param modelName - display name used when the id has no vendor prefix.
 * @returns bundled icon slug, or undefined when no brand is recognized.
 */
export function resolveModelBrandSlug(modelId: string, modelName: string): string | undefined {
  const id = stripModelIdQualifiers(modelId)
  const vendor = vendorPrefix(id)
  if (vendor === 'openrouter') return 'openrouter'
  for (const override of MODEL_ICON_SLUG_OVERRIDES) {
    if (override.pattern.test(id)) return override.slug
  }
  if (vendor !== undefined) {
    // The vendor prefix is authoritative: an unknown vendor must not borrow another
    // brand from its model name.
    return VENDOR_ICON_SLUGS[vendor]
  }
  if (/free\s+models\s+router/i.test(modelName)) return 'openrouter'
  for (const rule of LOBE_MODEL_ICON_RULES) {
    if (rule.pattern.test(modelName)) return rule.slug
  }
  return undefined
}

/**
 * Render a bundled brand icon for an AI model, falling back to the generic model glyph.
 * @param props - model id/name, pixel size, and optional wrapper className.
 * @returns a decorative icon element.
 */
export function ModelBrandIcon(
  { modelId, modelName, size = 16, className }:
  { modelId: string; modelName: string; size?: number; className?: string | undefined },
) {
  const slug = resolveModelBrandSlug(modelId, modelName)
  if (slug === undefined) {
    return (
      <span className={className} aria-hidden="true">
        <IconDataOutlineRegular size={size} />
      </span>
    )
  }
  return (
    <span className={className} aria-hidden="true">
      <span
        className={css.icon}
        data-brand={slug}
        style={{ width: size, height: size }}
      />
    </span>
  )
}
