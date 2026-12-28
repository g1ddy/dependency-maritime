import { useState } from 'react';
import { FileJson, Database } from 'lucide-react';
import { normalizeMaritimeGraph, type MaritimeCruiseResult } from '@/schema/dependency-cruiser';
import { ComplexityMetricsMapSchema } from '@/schema/complexity-metrics';
import { DeadCodeReportSchema, type DeadCodeReport } from '@/schema/dead-code';
import { ZodError } from 'zod';
import { type ComplexityMetricsMap } from '../types';
import { GenericDataSourceDialog, type DataSourcePreset } from '@/components/DataSourceDialog';

// Import data sources
import sampleData from '../../../../sample-data/dependency-graph.json';
import projectData from '../../../../.maritime/dependency-graph.json';

interface DataSourceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDataLoaded: (
    data: MaritimeCruiseResult,
    complexityMetrics?: ComplexityMetricsMap,
    deadCodeReport?: DeadCodeReport
  ) => void;
}

export const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20MB
export const MAX_MODULES = 2500;
export const MAX_DEPENDENCIES = 5000;

function isArtifactManifestPayload(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return typeof rec.schemaVersion === 'string' && typeof rec.artifacts === 'object' && rec.artifacts !== null;
}

export function DataSourceDialog({ open, onOpenChange, onDataLoaded }: DataSourceDialogProps) {
  const [loadingSource, setLoadingSource] = useState<'sample' | 'project' | 'upload' | null>(null);
  const [error, setError] = useState<{ title: string; description: string } | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    setError(null);
    setLoadingSource(null);
    onOpenChange(nextOpen);
  };

  const validateComplexity = (result: MaritimeCruiseResult): string | null => {
    if (result.modules.length > MAX_MODULES) {
      return `The graph contains ${result.modules.length} modules, exceeding the limit of ${MAX_MODULES}. Large graphs can cause browser performance issues.`;
    }

    let totalDependencies = 0;
    if (result.summary && typeof result.summary.totalDependenciesCruised === 'number') {
      totalDependencies = result.summary.totalDependenciesCruised;
    } else {
      totalDependencies = result.modules.reduce((sum, m) => sum + (m.dependencies?.length || 0), 0);
    }

    if (totalDependencies > MAX_DEPENDENCIES) {
      return `The graph contains ${totalDependencies} dependencies, exceeding the limit of ${MAX_DEPENDENCIES}. Large graphs can cause browser performance issues.`;
    }
    return null;
  };

  const loadData = (
    data: unknown,
    sourceName: string,
    complexityMetrics?: ComplexityMetricsMap,
    deadCodeReport?: DeadCodeReport
  ) => {
    try {
      const result = normalizeMaritimeGraph(data);

      const complexityError = validateComplexity(result);
      if (complexityError) {
        setError({
          title: "Graph Too Complex",
          description: complexityError
        });
        return;
      }

      if (deadCodeReport !== undefined) {
        onDataLoaded(result, complexityMetrics, deadCodeReport);
      } else {
        onDataLoaded(result, complexityMetrics);
      }
      onOpenChange(false);
      setError(null);
    } catch (err) {
      console.error(`Error loading ${sourceName}:`, err);
      if (err instanceof ZodError) {
        setError({
          title: 'Validation Error',
          description: 'The provided data is invalid. It does not match the expected dependency-cruiser JSON schema.'
        });
      } else {
        setError({
          title: 'Invalid Data',
          description: 'Failed to load the data source. The data does not match the expected format.'
        });
      }
    }
  };

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;

    for (const file of files) {
      if (file.size > MAX_FILE_SIZE) {
        setError({
          title: "File Too Large",
          description: `The file "${file.name}" exceeds the maximum allowed size of ${MAX_FILE_SIZE / (1024 * 1024)}MB.`
        });
        return;
      }
    }

    setLoadingSource('upload');
    try {
      if (files.length === 1) {
        const text = await files[0].text();
        const json: unknown = JSON.parse(text);
        loadData(json, files[0].name, undefined, undefined);
        return;
      }

      let graphPayload: unknown;
      let graphName = 'Uploaded Bundle';
      let complexityMetrics: ComplexityMetricsMap | undefined;
      let deadCodeReport: DeadCodeReport | undefined;

      for (const file of files) {
        const text = await file.text();
        const parsed: unknown = JSON.parse(text);

        if (isArtifactManifestPayload(parsed)) {
          continue;
        }

        const deadCodeResult = DeadCodeReportSchema.safeParse(parsed);
        if (deadCodeResult.success) {
          deadCodeReport = deadCodeResult.data;
          continue;
        }

        if (parsed && typeof parsed === 'object' && 'modules' in parsed) {
          graphPayload = parsed;
          graphName = file.name;
          continue;
        }

        const metricsResult = ComplexityMetricsMapSchema.safeParse(parsed);
        if (metricsResult.success) {
          complexityMetrics = metricsResult.data;
        }
      }

      if (graphPayload === undefined) {
        setError({
          title: 'Missing Dependency Graph',
          description: 'Please include a dependency-graph.json file alongside your optional complexity-metrics.json or dead-code.json files.'
        });
        return;
      }

      loadData(graphPayload, graphName, complexityMetrics, deadCodeReport);
    } catch (err) {
      console.error("Upload error:", err);
      let title = "Error";
      let description = "An unexpected error occurred during upload.";

      if (err instanceof SyntaxError) {
        title = "Invalid JSON";
        description = "The provided file content is not valid JSON.";
      }
      setError({ title, description });
    } finally {
      setLoadingSource(null);
    }
  };

  const handleProjectDataLoad = async () => {
    setLoadingSource('project');
    let metrics: ComplexityMetricsMap | undefined;
    let deadCode: DeadCodeReport | undefined;
    try {
      const mod = await import('../../../../.maritime/complexity-metrics.json');
      const targetData = (mod && typeof mod === 'object' && 'default' in mod)
        ? (mod).default
        : mod;
      const parseResult = ComplexityMetricsMapSchema.safeParse(targetData);
      if (parseResult.success) {
        metrics = parseResult.data;
      }
    } catch (e) {
      console.warn("Complexity metrics not found or invalid, skipping.", e);
    }

    const deadCodeLoaders = import.meta.glob<{ default?: unknown }>('../../../../.maritime/dead-code.json');
    const deadCodeLoader = Object.values(deadCodeLoaders)[0];
    if (deadCodeLoader) {
      try {
        const mod = await deadCodeLoader();
        const targetData = (mod && typeof mod === 'object' && 'default' in mod)
          ? mod.default
          : mod;
        const parseResult = DeadCodeReportSchema.safeParse(targetData);
        if (parseResult.success) {
          deadCode = parseResult.data;
        }
      } catch (e) {
        console.warn("Dead-code report not found or invalid, skipping.", e);
      }
    }

    try {
      loadData(projectData, "Project Graph", metrics, deadCode);
    } finally {
      setLoadingSource(null);
    }
  };

  const handleSampleDataLoad = async () => {
    setLoadingSource('sample');
    await new Promise(resolve => setTimeout(resolve, 300));
    try {
      loadData(sampleData, "Sample Data", undefined, undefined);
    } finally {
      setLoadingSource(null);
    }
  };

  const presets: DataSourcePreset[] = [
    {
      id: 'sample',
      label: 'Sample Data',
      icon: Database,
      onClick: () => void handleSampleDataLoad(),
      loading: loadingSource === 'sample',
      className: 'hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/30',
      iconClassName: 'text-blue-500'
    },
    {
      id: 'project',
      label: 'Project Graph',
      icon: FileJson,
      onClick: () => void handleProjectDataLoad(),
      loading: loadingSource === 'project',
      className: 'hover:border-green-500 hover:bg-green-50 dark:hover:bg-green-950/30',
      iconClassName: 'text-green-500'
    }
  ];

  return (
    <GenericDataSourceDialog
      open={open}
      onOpenChange={handleOpenChange}
      title="Select Data Source"
      description="Choose a preset graph or upload your exported .maritime/ JSON files (dependency-graph.json + optional complexity-metrics.json & dead-code.json)."
      presets={presets}
      onFileSelect={(file) => void handleFiles([file])}
      onFilesSelect={(files) => void handleFiles(files)}
      multiple
      accept=".json"
      uploadLabel="Click to upload or drag and drop"
      uploadSublabel="Single dependency-graph.json or multiple .maritime/*.json files"
      uploadLoading={loadingSource === 'upload'}
      error={error}
    />
  );
}
