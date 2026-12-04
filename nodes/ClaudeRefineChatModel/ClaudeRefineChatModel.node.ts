import type { ChatModelConfig } from '@n8n/ai-node-sdk';
import { supplyModel } from '@n8n/ai-node-sdk';
import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	ISupplyDataFunctions,
	SupplyData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import type { ClaudeChatModelSettings } from './ClaudeChatModel';
import { ClaudeChatModel } from './ClaudeChatModel';
import type { CacheTtl, ThinkingDisplay, ThinkingMode } from '../ClaudeRefine/GenericFunctions';
import {
	buildThinkingConfig,
	claudeApiRequestAllItems,
	parseJsonParameter,
} from '../ClaudeRefine/GenericFunctions';

const CACHE_TTL_OPTIONS = [
	{ name: '1 Hour', value: '1h', description: 'Ephemeral cache with a 1-hour time to live' },
	{ name: '5 Minutes', value: '5m', description: 'Ephemeral cache with a 5-minute time to live' },
	{ name: 'No Caching', value: 'none', description: 'Do not place a cache breakpoint here' },
];

interface ChatModelOptions {
	maxTokens?: number;
	temperature?: number;
	topP?: number;
	topK?: number;
	thinkingMode?: ThinkingMode;
	thinkingBudget?: number;
	thinkingDisplay?: ThinkingDisplay;
	effort?: string;
	speed?: string;
	refusalFallback?: string;
	betas?: string;
	timeout?: number;
	requestOverridesJson?: string;
}

export class ClaudeRefineChatModel implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Claude Refine Chat Model',
		name: 'claudeRefineChatModel',
		icon: {
			light: 'file:../../icons/claude-refine.svg',
			dark: 'file:../../icons/claude-refine.dark.svg',
		},
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["model"]}}',
		description:
			'Claude chat model for AI Agents and chains, with block-level prompt caching, extended thinking, effort control and fast mode',
		defaults: {
			name: 'Claude Refine Chat Model',
		},
		codex: {
			categories: ['AI'],
			subcategories: {
				AI: ['Language Models', 'Root Nodes'],
				'Language Models': ['Chat Models (Recommended)'],
			},
			resources: {
				primaryDocumentation: [
					{ url: 'https://github.com/BenNotix/n8n-nodes-claude-refine?tab=readme-ov-file' },
				],
			},
		},
		inputs: [],
		outputs: [NodeConnectionTypes.AiLanguageModel],
		builderHint: {
			searchHint:
				'Claude chat model sub-node for the AI Agent, chains and other root nodes. Prefer it over the built-in Anthropic Chat Model when the agent loop needs prompt caching of the system prompt, tools and conversation, effort control, adaptive thinking, fast mode or refusal fallback.',
			relatedNodes: [
				{
					nodeType: 'n8n-nodes-claude-refine.claudeRefine',
					relationHint:
						'Calls the rest of the Claude API (messages, batches, files, token counting) with the same credential',
				},
			],
		},
		outputNames: ['Model'],
		credentials: [{ name: 'claudeRefineApi', required: true }],
		properties: [
			{
				displayName: 'Connect this node to the Chat Model input of an AI Agent, chain or LLM node',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Model Name or ID',
				name: 'model',
				type: 'options',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				typeOptions: { loadOptionsMethod: 'getModels' },
				required: true,
				default: '',
			},
			{
				displayName: 'Prompt Caching',
				name: 'promptCaching',
				type: 'collection',
				placeholder: 'Add Cache Breakpoint',
				default: {},
				description:
					'Prompt caching breakpoints, re-applied on every model call of the agent loop. Cached prefixes cost 10% or less of the input price to read and do not count toward input-token rate limits.',
				options: [
					{
						displayName: 'Cache Conversation',
						name: 'conversationTtl',
						type: 'options',
						options: CACHE_TTL_OPTIONS,
						default: '5m',
						description:
							'Place a breakpoint on the last message of every call, so each agent step re-reads the previous steps from cache. This is the biggest saving for tool-using agents.',
					},
					{
						displayName: 'Cache System Prompt',
						name: 'systemTtl',
						type: 'options',
						options: CACHE_TTL_OPTIONS,
						default: '5m',
						description: 'Place a breakpoint after the system prompt of the agent',
					},
					{
						displayName: 'Cache Tool Definitions',
						name: 'toolsTtl',
						type: 'options',
						options: CACHE_TTL_OPTIONS,
						default: '5m',
						description: 'Place a breakpoint after the last tool definition bound by the agent',
					},
				],
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Anthropic Beta Headers',
						name: 'betas',
						type: 'string',
						default: '',
						placeholder: 'e.g. task-budgets-2026-03-13',
						description:
							'Comma-separated anthropic-beta feature flags to send with every request of this model',
					},
					{
						displayName: 'Effort',
						name: 'effort',
						type: 'options',
						options: [
							{ name: 'Default (Model Default)', value: 'default' },
							{ name: 'High', value: 'high' },
							{ name: 'Low', value: 'low' },
							{ name: 'Max', value: 'max' },
							{ name: 'Medium', value: 'medium' },
							{ name: 'Xhigh', value: 'xhigh' },
						],
						default: 'default',
						description:
							'How many tokens Claude may spend thinking and answering, on the scale low, medium, high, xhigh, max. The model default is high, or medium on Opus 5.5 and Haiku 5.5. Xhigh needs a Claude 5 model or Opus 4.7 and newer. Haiku 4.5 does not support effort.',
					},
					{
						displayName: 'Max Tokens',
						name: 'maxTokens',
						type: 'number',
						typeOptions: { minValue: 1 },
						default: 4096,
						description: 'Hard cap on generated tokens per model call (thinking + text combined)',
					},
					{
						displayName: 'Refusal Fallback (Beta)',
						name: 'refusalFallback',
						type: 'options',
						options: [
							{
								name: 'Default Routing',
								value: 'default',
								description:
									'Retry a refused request on the fallback model that Anthropic recommends',
							},
							{ name: 'None', value: 'none' },
						],
						default: 'none',
						description:
							"Whether the API retries a request that the safety classifiers refused on another model, billed at that model's rates. Sends the server-side-fallback-2026-07-01 beta header. Not available on Haiku 5.5.",
					},
					{
						displayName: 'Request Body Overrides (JSON)',
						name: 'requestOverridesJson',
						type: 'json',
						typeOptions: { rows: 4 },
						default: '',
						description:
							'Object merged into every request body last (top-level keys overwrite). Escape hatch for API features without a dedicated field.',
					},
					{
						displayName: 'Speed',
						name: 'speed',
						type: 'options',
						options: [
							{
								name: 'Fast',
								value: 'fast',
								description: 'Up to 2.5x more output tokens per second, at premium pricing',
							},
							{ name: 'Standard', value: 'standard' },
						],
						default: 'standard',
						description:
							'Inference speed. Fast mode works on Opus 5.5, Fable 5.2 and Mythos 5.2. Opus 5 also needs the fast-mode-2026-02-01 beta header.',
					},
					{
						displayName: 'Temperature',
						name: 'temperature',
						type: 'number',
						typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 2 },
						default: 1,
						description:
							'Randomness of the response, from 0 to 1. Fable models and Opus 4.7 or newer reject it. Sonnet 5, Sonnet 5.5 and Haiku 5.5 reject any value except the default.',
					},
					{
						displayName: 'Thinking Budget (Legacy)',
						name: 'thinkingBudget',
						type: 'number',
						typeOptions: { minValue: 1024 },
						default: 1024,
						description:
							'Thinking token budget, only used when Thinking Mode is "Legacy Budget". Claude Opus 4.6, Sonnet 4.6, Haiku 4.5 and older models only.',
					},
					{
						displayName: 'Thinking Display',
						name: 'thinkingDisplay',
						type: 'options',
						options: [
							{ name: 'Default', value: 'default' },
							{ name: 'Omitted', value: 'omitted' },
							{
								name: 'Progress Updates (Beta)',
								value: 'updates',
								description:
									'Reasoning stays hidden, but the short progress updates that Fable models write between tool calls come back as text. Sends the thinking-display-updates-2026-08-18 beta header.',
							},
							{ name: 'Summarized', value: 'summarized' },
						],
						default: 'default',
						description:
							'Visibility of the thinking blocks in responses (Adaptive and Legacy Budget modes only)',
					},
					{
						displayName: 'Thinking Mode',
						name: 'thinkingMode',
						type: 'options',
						options: [
							{
								name: 'Adaptive',
								value: 'adaptive',
								description:
									'Claude decides when and how much to think (Claude 4.6 and newer models)',
							},
							{
								name: 'Between Tools',
								value: 'betweenTools',
								description:
									'Turn off up-front thinking but keep short progress updates between tool calls. Claude Sonnet 5.5 only, at effort High or lower.',
							},
							{
								name: 'Default (Model Behavior)',
								value: 'default',
								description:
									'Do not send a thinking parameter. Thinking is on for Claude 5 models (Fable, Opus, Sonnet, Haiku), off for older models.',
							},
							{
								name: 'Disabled',
								value: 'disabled',
								description:
									'Turn thinking off. Rejected by Fable 5.x, Opus 5.5 and Sonnet 5.5. Opus 5 and Haiku 5.5 accept it only at effort High or lower.',
							},
							{
								name: 'Legacy Budget',
								value: 'budget',
								description: 'Fixed thinking token budget. Claude 4.6 and older models only.',
							},
						],
						default: 'default',
					},
					{
						displayName: 'Timeout (Ms)',
						name: 'timeout',
						type: 'number',
						typeOptions: { minValue: 1000 },
						default: 300000,
						description: 'Maximum time to wait for each model call',
					},
					{
						displayName: 'Top K',
						name: 'topK',
						type: 'number',
						typeOptions: { minValue: 1 },
						default: 40,
						description:
							'Sample only from the top K options per token. Same model restrictions as Temperature.',
					},
					{
						displayName: 'Top P',
						name: 'topP',
						type: 'number',
						typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 3 },
						default: 0.999,
						description: 'Nucleus sampling threshold. Same model restrictions as Temperature.',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getModels(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const models = await claudeApiRequestAllItems.call(this, '/v1/models');
				return models
					.map((model) => ({
						name: (model.display_name as string) ?? (model.id as string),
						value: model.id as string,
					}))
					.sort((a, b) => a.name.localeCompare(b.name));
			},
		},
	};

	async supplyData(this: ISupplyDataFunctions, itemIndex: number): Promise<SupplyData> {
		const modelId = this.getNodeParameter('model', itemIndex) as string;
		const caching = this.getNodeParameter('promptCaching', itemIndex, {}) as {
			systemTtl?: CacheTtl;
			toolsTtl?: CacheTtl;
			conversationTtl?: CacheTtl;
		};
		const options = this.getNodeParameter('options', itemIndex, {}) as ChatModelOptions;

		const { thinking, betas: thinkingBetas } = buildThinkingConfig(
			options.thinkingMode,
			options.thinkingDisplay,
			options.thinkingBudget,
		);

		const settings: ClaudeChatModelSettings = {
			maxTokens: options.maxTokens ?? 4096,
			thinking,
			effort:
				options.effort !== undefined && options.effort !== 'default' ? options.effort : undefined,
			speed: options.speed === 'fast' ? 'fast' : undefined,
			refusalFallback: options.refusalFallback === 'default',
			systemTtl: caching.systemTtl,
			toolsTtl: caching.toolsTtl,
			conversationTtl: caching.conversationTtl,
			betas: [
				...(options.betas ?? '')
					.split(',')
					.map((beta) => beta.trim())
					.filter(Boolean),
				...thinkingBetas,
			],
			requestOverrides: parseJsonParameter.call(
				this,
				options.requestOverridesJson,
				'Request Body Overrides (JSON)',
				itemIndex,
			) as IDataObject | undefined,
			timeout: options.timeout,
		};

		const defaultConfig: ChatModelConfig = {};
		if (options.temperature !== undefined) {
			defaultConfig.temperature = options.temperature;
		}
		if (options.topP !== undefined) {
			defaultConfig.topP = options.topP;
		}
		if (options.topK !== undefined) {
			defaultConfig.topK = options.topK;
		}

		const chatModel = new ClaudeChatModel(this, modelId, settings, defaultConfig);
		// @n8n/ai-utilities resolves its own n8n-workflow copy, so its
		// ISupplyDataFunctions is nominally (not structurally) different
		return supplyModel(this as unknown as Parameters<typeof supplyModel>[0], chatModel);
	}
}
