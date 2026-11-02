/** Prints what the memory graph knows: risk-ranked scenarios, brittle elements, API error rates. */
import { MemoryGraph } from '../src/core/memoryGraph';

const m = MemoryGraph.instance();
console.log('Graph:', m.stats());
console.log('\nRun these first (risk ranked):');
console.table(m.riskRankedScenarios(15));
console.log('\nUnstable elements (healed / failed):');
console.table(m.unstableElements(15));
console.log('\nAPI operations with errors:');
console.table(m.nodes('api', (n) => (n.props.errors ?? 0) > 0).map((n) => ({ op: n.label, calls: n.props.calls, errors: n.props.errors, lastStatus: n.props.lastStatus })));
