## 🚨 Automated Complexity Report

### 📐 Architectural Folder Coupling & Instability Metrics
| Folder / Namespace | Modules | Afferent ($C_a$) | Efferent ($C_e$) | Instability ($I$) |
| :--- | :--- | :--- | :--- | :--- |
| `src` | 4 | 0 ($C_a$) | 11 ($C_e$) | **1** |
| `src/cli` | 22 | 0 ($C_a$) | 4 ($C_e$) | **1** |
| `src/components` | 17 | 8 ($C_a$) | 1 ($C_e$) | **0.111** |
| `src/features/relationships` | 6 | 1 ($C_a$) | 2 ($C_e$) | **0.667** |
| `src/features/visualization` | 19 | 1 ($C_a$) | 13 ($C_e$) | **0.929** |
| `src/lib` | 1 | 16 ($C_a$) | 0 ($C_e$) | **0** |
| `src/schema` | 4 | 17 ($C_a$) | 0 ($C_e$) | **0** |

### 🧹 Dead Code & Dependency Hygiene (knip v6.59.0)
* **Status**: measured (config: fallback)
* **Unused Files**: 0 | **Unused Exports**: 32 | **Unused Types**: 11
* **Unused Dependencies**: 3 | **Unlisted Dependencies**: 2 | **Unresolved Imports**: 0
* _Note: Dead-code findings are reviewable evidence rather than automatically safe deletions; dynamic imports, framework conventions, and test helpers may require explicit entry-point configuration._

**Unused Dependencies:**
- `autoprefixer` (devDependency in `package.json`)
- `postcss` (devDependency in `package.json`)
- `web-worker` (devDependency in `package.json`)

**Unlisted Dependencies:**
- `js-yaml` in `tests/action-ref-resolution.test.ts`
- `js-yaml` in `tests/cli-pack-smoke.test.ts`


**Last Updated:** 2026-12-27

### 🏥 Repository Health Score: **67.0 / 100**

*   **Formula**: 100 - Penalties for Files exceeding thresholds (LOC > 300, Complexity > 10, Fan-Out > 15).
*   **Total Graph Files**: 71
*   **Measured Files**: 71
*   **Unmeasured Files**: 0

### 🧭 Maintainability Score: **82.8 / 100**
* **Raw Severity Dimensions**: Complexity Excess `0.318` | LOC Excess `0.065` | Coupling Excess `0.003` | **Dead-Code Ratio**: 26.8%
* **Hotspot Classification**: 37 Active Hotspot(s) | 7 Deletion Candidate(s) | 9 Stability Hub(s)

**Architectural Stability Hubs (Low Complexity, High Fan-In):**
- `src/cli/analyze/models.ts` (Fan-In: 16, Complexity: 1, Centrality: 0.0637)
- `src/lib/utils.ts` (Fan-In: 16, Complexity: 1, Centrality: 0.1067)
- `src/schema/dead-code.ts` (Fan-In: 9, Complexity: 1, Centrality: 0.0557)
- `src/schema/dependency-cruiser.ts` (Fan-In: 9, Complexity: 1, Centrality: 0.0267)
- `src/features/visualization/types.ts` (Fan-In: 8, Complexity: 1, Centrality: 0.0237)

**Dead / Unused Complexity (Deletion Candidates Before Refactoring):**
- `src/cli/analyze/architecture-debt.ts` (Score: 75.6, Dead Findings: 2)
- `src/features/visualization/logic/metrics.ts` (Score: 58.9, Dead Findings: 2)
- `src/cli/analyze/dead-code-policy.ts` (Score: 51.8, Dead Findings: 1)
- `src/features/relationships/components/DataSourceDialog.tsx` (Score: 47.4, Dead Findings: 1)
- `src/components/ui/dropdown-menu.tsx` (Score: 32.6, Dead Findings: 9)

### 🔥 Top 10 High-Complexity Files (Compound Score)
_Score = (LOC/10) + (Complexity*2) + (FanOut*2) + (Instability*20)_

| File | Score | LOC | Complexity | Fan-Out | Instability | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `src/cli/analyze/knip-adapter.ts` | **176.7** | 487 | 57 | 2 | 0.5 | Active |
| `src/cli/graph/render-dot.ts` | **172** | 840 | 37 | 2 | 0.5 | Active |
| `src/cli/validate/validate.ts` | **121.4** | 169 | 41 | 5 | 0.63 | Active |
| `src/cli/commands/analyze.ts` | **116.3** | 314 | 23 | 11 | 0.85 | Active |
| `src/features/visualization/store.ts` | **112.5** | 667 | 7 | 10 | 0.59 | Active |
| `src/cli/analyze/adapters.ts` | **104.8** | 461 | 24 | 2 | 0.33 | Active |
| `src/features/visualization/components/NodeInspectorPanel.tsx` | **99.5** | 240 | 22 | 7 | 0.88 | Active |
| `src/cli/analyze/calculate-metrics.ts` | **99.3** | 413 | 19 | 5 | 0.5 | Active |
| `src/cli/index.ts` | **94.1** | 121 | 13 | 18 | 1 | Active |
| `src/features/visualization/components/DependencyGraph.tsx` | **89.5** | 264 | 17 | 6 | 0.86 | Active |

### 🧠 Top 10 Logic-Heavy Files (Cyclomatic Complexity)
| File | Max Complexity | LOC |
| :--- | :--- | :--- |
| `src/cli/analyze/knip-adapter.ts` | **57** | 487 |
| `src/cli/validate/validate.ts` | **41** | 169 |
| `src/cli/graph/render-dot.ts` | **37** | 840 |
| `src/cli/analyze/adapters.ts` | **24** | 461 |
| `src/cli/analyze/architecture-debt.ts` | **24** | 216 |
| `src/cli/analyze/render-markdown-report.ts` | **23** | 198 |
| `src/cli/commands/analyze.ts` | **23** | 314 |
| `src/features/visualization/components/NodeInspectorPanel.tsx` | **22** | 240 |
| `src/cli/analyze/calculate-metrics.ts` | **19** | 413 |
| `src/cli/analyze/impact.ts` | **19** | 106 |
