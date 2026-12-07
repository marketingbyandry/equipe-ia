import { expect, test } from 'claude-code/testing'
import { agentOffert, boite, filtrerListeSkills, outilOffert } from '../src/filtrage'

const b = boite(['superpowers:*', 'firecrawl', 'mcp__scrapling__*', 'Fireflies', 'Zoho Desk', 'Gmail en lecture', 'subagent-driven-development'], ['dev-builder', 'architect', 'Plan'])

test('outil natif : toujours offert, même hors boîte', () => {
  for (const n of ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'ToolSearch', 'WebSearch', 'Skill', 'Agent']) expect(outilOffert(n, b)).toBe(true)
})

test('MCP : motif mcp__x__*, nom exact, socle (demander_a et claude-mem)', () => {
  expect(outilOffert('mcp__scrapling__fetch', b)).toBe(true)
  expect(outilOffert('mcp__scraplingx__fetch', b)).toBe(false)
  expect(outilOffert('mcp__equipe-ia__demander_a', b)).toBe(true)
  expect(outilOffert('mcp__plugin_claude-mem_mcp-search__search', b)).toBe(true)
  expect(outilOffert('mcp__buffer__create_post', b)).toBe(false)
  expect(outilOffert('mcp__buffer__create_post', boite(['mcp__buffer__create_post'], []))).toBe(true)
})

test('libellé de connecteur : nom du serveur (Fireflies, Zoho Desk), table pour les libellés longs (Gmail en lecture)', () => {
  expect(outilOffert('mcp__plugin_product-management_fireflies__get_transcript', b)).toBe(true)
  expect(outilOffert('mcp__plugin_small-business_zoho-desk__list_tickets', b)).toBe(true)
  expect(outilOffert('mcp__plugin_small-business_zoho-crm__list', b)).toBe(false)
  expect(outilOffert('mcp__claude_ai_Gmail__search_threads', b)).toBe(true)
  expect(outilOffert('mcp__claude_ai_Gmail__reply', b)).toBe(false)
})

test('une boîte vide n offre que le socle et les natifs', () => {
  expect(outilOffert('mcp__scrapling__fetch', boite([], []))).toBe(false)
  expect(outilOffert('Bash', boite([], []))).toBe(true)
})

test('agents : nom exact (insensible à la casse), préfixe de plugin facultatif, general-purpose du socle', () => {
  expect(agentOffert('dev-builder', b)).toBe(true)
  expect(agentOffert('everything-claude-code:architect', b)).toBe(true)
  expect(agentOffert('plan', b)).toBe(true)
  expect(agentOffert('general-purpose', b)).toBe(true)
  expect(agentOffert('quality-reviewer', b)).toBe(false)
  expect(agentOffert('equipe-ia:builder', b)).toBe(false)
})

const LISTE = [
  '- agent-desktop: Opère le bureau.\nSuite de la description.',
  '- firecrawl: Scrape le web.',
  '- superpowers:brainstorming: Idées.',
  '- cap: Cap du jour.',
  '- subagent: pas offert.',
  '- init',
  '- superpowers:subagent-driven-development: Sous-agents.',
].join('\n')

test('skill_listing : garde les lignes offertes (et leur suite), retire les autres', () => {
  expect(filtrerListeSkills(LISTE, b)).toBe('- firecrawl: Scrape le web.\n- superpowers:brainstorming: Idées.\n- cap: Cap du jour.\n- superpowers:subagent-driven-development: Sous-agents.')
})

test('skill_listing : rien d offert -> null ; entête avant la première ligne conservé', () => {
  expect(filtrerListeSkills('- zzz: x', boite([], []))).toBeNull()
  expect(filtrerListeSkills('Skills :\n- cap: Cap.\n- zzz: x', boite([], []))).toBe('Skills :\n- cap: Cap.')
})

test('libellés de la table : Mailchimp, Apollo, Monday, Intercom en lecture', () => {
  expect(outilOffert('mcp__plugin_small-business_intuit-mailchimp__list', boite(['Mailchimp'], []))).toBe(true)
  expect(outilOffert('mcp__plugin_small-business_apollo-io__x', boite(['Apollo'], []))).toBe(true)
  expect(outilOffert('mcp__plugin_small-business_monday-com__x', boite(['Monday'], []))).toBe(true)
  expect(outilOffert('mcp__plugin_product-management_intercom__x', boite(['Intercom en lecture'], []))).toBe(true)
})
