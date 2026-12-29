## 🚨 Automated Complexity Report

### 📐 Architectural Folder Coupling & Instability Metrics
| Folder / Namespace | Modules | Afferent ($C_a$) | Efferent ($C_e$) | Instability ($I$) |
| :--- | :--- | :--- | :--- | :--- |
| `src` | 4 | 0 ($C_a$) | 11 ($C_e$) | **1** |
| `src/cli` | 23 | 0 ($C_a$) | 5 ($C_e$) | **1** |
| `src/components` | 16 | 8 ($C_a$) | 1 ($C_e$) | **0.111** |
| `src/features/relationships` | 6 | 1 ($C_a$) | 2 ($C_e$) | **0.667** |
| `src/features/visualization` | 20 | 1 ($C_a$) | 16 ($C_e$) | **0.941** |
| `src/lib` | 2 | 18 ($C_a$) | 3 ($C_e$) | **0.143** |
| `src/schema` | 4 | 21 ($C_a$) | 0 ($C_e$) | **0** |

### 🧹 Dead Code & Dependency Hygiene (knip v6.59.0)
* **Status**: measured (config: discovered)
* **Unused Files**: 0 | **Unused Exports**: 0 | **Unused Types**: 1
* **Unused Dependencies**: 0 | **Unlisted Dependencies**: 0 | **Unresolved Imports**: 0
* _Note: Dead-code findings are reviewable evidence rather than automatically safe deletions; dynamic imports, framework conventions, and test helpers may require explicit entry-point configuration._

**Indirectly Referenced Dependencies (verify before removing):**
- `web-worker` (devDependency in `package.json` — referenced by `elkjs (lib/main.js)`)


**Last Updated:** 2026-12-28

### 🏥 Repository Health Score: **59.0 / 100**

*   **Formula**: 100 - Penalties for Files exceeding thresholds (LOC > 300, Complexity > 10, Fan-Out > 15).
*   **Total Graph Files**: 73
*   **Measured Files**: 73
*   **Unmeasured Files**: 0

### 🧭 Maintainability Score: **81.4 / 100**
* **Raw Severity Dimensions**: Complexity Excess `0.416` | LOC Excess `0.085` | Coupling Excess `0.003` | **Dead-Code Ratio**: 0.3%
* **Hotspot Classification**: 34 Active Hotspot(s) | 0 Deletion Candidate(s) | 9 Stability Hub(s)

**Architectural Stability Hubs (Low Complexity, High Fan-In):**
- `src/cli/analyze/models.ts` (Fan-In: 16, Complexity: 1, Centrality: 0.0608)
- `src/lib/utils.ts` (Fan-In: 15, Complexity: 1, Centrality: 0.0947)
- `src/schema/dead-code.ts` (Fan-In: 14, Complexity: 1, Centrality: 0.0721)
- `src/features/visualization/types.ts` (Fan-In: 9, Complexity: 1, Centrality: 0.0198)
- `src/schema/dependency-cruiser.ts` (Fan-In: 9, Complexity: 1, Centrality: 0.0242)

### 🔥 Top 10 High-Complexity Files (Compound Score)
_Score = (LOC/10) + (Complexity*2) + (FanOut*2) + (Instability*20)_

| File | Score | LOC | Complexity | Fan-Out | Instability | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `src/features/visualization/store.ts` | **221.7** | 1121 | 33 | 15 | 0.68 | Active |
| `src/cli/analyze/knip-adapter.ts` | **180.9** | 489 | 57 | 3 | 0.6 | Active |
| `src/cli/graph/render-dot.ts` | **172** | 840 | 37 | 2 | 0.5 | Active |
| `src/features/visualization/logic/metrics.ts` | **132.6** | 266 | 41 | 4 | 0.8 | Active |
| `src/cli/validate/validate.ts` | **121.4** | 169 | 41 | 5 | 0.63 | Active |
| `src/cli/commands/analyze.ts` | **119.9** | 330 | 24 | 11 | 0.85 | Active |
| `src/features/visualization/components/NodeInspectorPanel.tsx` | **117.9** | 301 | 27 | 8 | 0.89 | Active |
| `src/features/visualization/components/GraphOverlay.tsx` | **113.7** | 372 | 17 | 12 | 0.92 | Active |
| `src/cli/analyze/adapters.ts` | **104.8** | 461 | 24 | 2 | 0.33 | Active |
| `src/cli/index.ts` | **94.1** | 121 | 13 | 18 | 1 | Active |

### 🧠 Top 10 Logic-Heavy Files (Cyclomatic Complexity)
| File | Max Complexity | LOC |
| :--- | :--- | :--- |
| `src/cli/analyze/knip-adapter.ts` | **57** | 489 |
| `src/cli/validate/validate.ts` | **41** | 169 |
| `src/features/visualization/logic/metrics.ts` | **41** | 266 |
| `src/cli/graph/render-dot.ts` | **37** | 840 |
| `src/features/visualization/store.ts` | **33** | 1121 |
| `src/features/visualization/components/NodeInspectorPanel.tsx` | **27** | 301 |
| `src/cli/analyze/render-markdown-report.ts` | **25** | 201 |
| `src/cli/analyze/adapters.ts` | **24** | 461 |
| `src/cli/analyze/architecture-debt.ts` | **24** | 216 |
| `src/cli/commands/analyze.ts` | **24** | 330 |
