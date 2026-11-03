// Builds every school's dataset off the main thread and sends back one summary per school,
// so the network map can fill in while the page stays responsive. Each school is evaluated
// against its own absence rules.
import { SCHOOLS } from './schools'
import { generateDataset } from './synthetic'
import { indexDataset } from './store'
import { summariseSchool } from './network'
import { rulesFor, type RulesBySchool } from './rules'

self.onmessage = (e: MessageEvent<{ rules: RulesBySchool }>) => {
  for (const spec of SCHOOLS) {
    const summary = summariseSchool(indexDataset(generateDataset(spec)), rulesFor(e.data.rules, spec.school_id))
    self.postMessage({ summary })
  }
  self.postMessage({ done: true })
}
