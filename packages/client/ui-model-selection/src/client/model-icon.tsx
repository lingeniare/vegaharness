/** Colored AI brand icons mapped from @lobehub/icons model and provider patterns. */
import type { ComponentType, CSSProperties } from 'react'
import { IconDataOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import ClaudeColor from '@lobehub/icons/es/Claude/components/Color.js'
import CohereColor from '@lobehub/icons/es/Cohere/components/Color.js'
import DeepSeekColor from '@lobehub/icons/es/DeepSeek/components/Color.js'
import DoubaoColor from '@lobehub/icons/es/Doubao/components/Color.js'
import GeminiColor from '@lobehub/icons/es/Gemini/components/Color.js'
import GemmaColor from '@lobehub/icons/es/Gemma/components/Color.js'
import GoogleColor from '@lobehub/icons/es/Google/components/Color.js'
import GrokMono from '@lobehub/icons/es/Grok/components/Mono.js'
import HunyuanColor from '@lobehub/icons/es/Hunyuan/components/Color.js'
import KimiColor from '@lobehub/icons/es/Kimi/components/Color.js'
import MetaColor from '@lobehub/icons/es/Meta/components/Color.js'
import MinimaxColor from '@lobehub/icons/es/Minimax/components/Color.js'
import MistralColor from '@lobehub/icons/es/Mistral/components/Color.js'
import NovaColor from '@lobehub/icons/es/Nova/components/Color.js'
import NvidiaColor from '@lobehub/icons/es/Nvidia/components/Color.js'
import OpenAIMono from '@lobehub/icons/es/OpenAI/components/Mono.js'
import PerplexityColor from '@lobehub/icons/es/Perplexity/components/Color.js'
import QwenColor from '@lobehub/icons/es/Qwen/components/Color.js'
import StepfunMono from '@lobehub/icons/es/Stepfun/components/Mono.js'
import XiaomiMiMoMono from '@lobehub/icons/es/XiaomiMiMo/components/Mono.js'
import YiColor from '@lobehub/icons/es/Yi/components/Color.js'
import ZAIMono from '@lobehub/icons/es/ZAI/components/Mono.js'

interface BrandIconProps {
  size?: number | string
  style?: CSSProperties
  'aria-hidden'?: boolean | 'true' | 'false'
}

interface BrandRule {
  readonly pattern: RegExp
  readonly Icon: ComponentType<BrandIconProps>
  readonly color?: string
}

const BRAND_RULES: readonly BrandRule[] = [
  { pattern: /\bgpt-3/i, Icon: OpenAIMono, color: '#19C37D' },
  { pattern: /\bgpt-4/i, Icon: OpenAIMono, color: '#AB68FF' },
  { pattern: /\bgpt-5/i, Icon: OpenAIMono, color: '#F86AA4' },
  { pattern: /(?:^|\/|\b)(?:o1|o3|o4)(?:-|$|\b)/i, Icon: OpenAIMono, color: '#F9C322' },
  { pattern: /(?:^|\/|\b)(?:gpt-|openai|codex)/i, Icon: OpenAIMono, color: '#10A37F' },
  { pattern: /claude|anthropic/i, Icon: ClaudeColor },
  { pattern: /deepseek/i, Icon: DeepSeekColor },
  { pattern: /gemini|nano-banana/i, Icon: GeminiColor },
  { pattern: /gemma/i, Icon: GemmaColor },
  { pattern: /(?:^|\/)google\//i, Icon: GoogleColor },
  { pattern: /grok|x-ai|xai/i, Icon: GrokMono, color: '#1D9BF0' },
  { pattern: /qwen/i, Icon: QwenColor },
  { pattern: /minimax/i, Icon: MinimaxColor },
  { pattern: /mistral|mixtral|codestral|pixtral|magistral/i, Icon: MistralColor },
  { pattern: /llama|meta-llama|(?:^|\/)meta\//i, Icon: MetaColor },
  { pattern: /kimi|moonshot/i, Icon: KimiColor },
  { pattern: /glm|zhipu|z-ai/i, Icon: ZAIMono, color: '#3859FF' },
  { pattern: /doubao|bytedance|seed-/i, Icon: DoubaoColor },
  { pattern: /nvidia|nemotron/i, Icon: NvidiaColor },
  { pattern: /cohere|command|aya/i, Icon: CohereColor },
  { pattern: /perplexity|sonar/i, Icon: PerplexityColor },
  { pattern: /nova|amazon\//i, Icon: NovaColor },
  { pattern: /hunyuan/i, Icon: HunyuanColor },
  { pattern: /stepfun|(?:^|\/)step-/i, Icon: StepfunMono, color: '#0066FF' },
  { pattern: /mimo|xiaomi/i, Icon: XiaomiMiMoMono, color: '#FF6900' },
  { pattern: /(?:^|\/)yi-|01-ai/i, Icon: YiColor },
]

function resolveBrand(modelId: string, modelName: string): BrandRule | undefined {
  for (const rule of BRAND_RULES) {
    if (rule.pattern.test(modelId) || rule.pattern.test(modelName)) return rule
  }
  return undefined
}

/**
 * Render a colored @lobehub/icons brand icon for an AI model, falling back to the generic model glyph.
 * @param props - model id/name, pixel size, and optional wrapper className.
 * @returns a decorative icon element.
 */
export function ModelBrandIcon(
  { modelId, modelName, size = 16, className }:
  { modelId: string; modelName: string; size?: number; className?: string | undefined },
) {
  const brand = resolveBrand(modelId, modelName)
  if (brand === undefined) {
    return (
      <span className={className} aria-hidden="true">
        <IconDataOutlineRegular size={size} />
      </span>
    )
  }
  const { Icon, color } = brand
  return (
    <span className={className} aria-hidden="true">
      <Icon size={size} aria-hidden="true" {...(color === undefined ? {} : { style: { color } })} />
    </span>
  )
}
