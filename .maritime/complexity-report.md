## 🚨 Automated Complexity Report

### 📐 Architectural Folder Coupling & Instability Metrics
| Folder / Namespace | Modules | Afferent ($C_a$) | Efferent ($C_e$) | Instability ($I$) |
| :--- | :--- | :--- | :--- | :--- |
| `src` | 4 | 0 ($C_a$) | 11 ($C_e$) | **1** |
| `src/cli` | 22 | 0 ($C_a$) | 4 ($C_e$) | **1** |
| `src/components` | 16 | 8 ($C_a$) | 1 ($C_e$) | **0.111** |
| `src/features/relationships` | 6 | 1 ($C_a$) | 2 ($C_e$) | **0.667** |
| `src/features/visualization` | 19 | 1 ($C_a$) | 13 ($C_e$) | **0.929** |
| `src/lib` | 1 | 15 ($C_a$) | 0 ($C_e$) | **0** |
| `src/schema` | 4 | 17 ($C_a$) | 0 ($C_e$) | **0** |

### 🧹 Dead Code & Dependency Hygiene (knip v6.59.0)
* **Status**: measured (config: discovered)
* **Unused Files**: 0 | **Unused Exports**: 0 | **Unused Types**: 0
* **Unused Dependencies**: 0 | **Unlisted Dependencies**: 0 | **Unresolved Imports**: 0
* _Note: Dead-code findings are reviewable evidence rather than automatically safe deletions; dynamic imports, framework conventions, and test helpers may require explicit entry-point configuration._


**Last Updated:** 2026-12-28

### 🏥 Repository Health Score: **67.0 / 100**

*   **Formula**: 100 - Penalties for Files exceeding thresholds (LOC > 300, Complexity > 10, Fan-Out > 15).
*   **Total Graph Files**: 70
*   **Measured Files**: 70
*   **Unmeasured Files**: 0

### 🧭 Maintainability Score: **85.5 / 100**
* **Raw Severity Dimensions**: Complexity Excess `0.323` | LOC Excess `0.066` | Coupling Excess `0.003` | **Dead-Code Ratio**: 0.0%
* **Hotspot Classification**: 44 Active Hotspot(s) | 0 Deletion Candidate(s) | 9 Stability Hub(s)

**Architectural Stability Hubs (Low Complexity, High Fan-In):**
- `src/cli/analyze/models.ts` (Fan-In: 16, Complexity: 1, Centrality: 0.0645)
- `src/lib/utils.ts` (Fan-In: 15, Complexity: 1, Centrality: 0.1022)
- `src/schema/dead-code.ts` (Fan-In: 9, Complexity: 1, Centrality: 0.0564)
- `src/schema/dependency-cruiser.ts` (Fan-In: 9, Complexity: 1, Centrality: 0.0271)
- `src/features/visualization/types.ts` (Fan-In: 8, Complexity: 1, Centrality: 0.024)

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
