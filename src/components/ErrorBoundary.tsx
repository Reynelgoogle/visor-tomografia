import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: ''
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Error inesperado en la interfaz.'
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[Visor de Tomografía] ErrorBoundary capturó una excepción:', error, info.componentStack);
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-full bg-[#F1F0EA] text-[#191C24] flex items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-xl border border-[#DEDAD0] bg-[#FBFAF6] p-6 shadow-sm space-y-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#24406F]">
              Visor de Tomografía
            </p>
            <h1 className="text-lg font-semibold text-[#191C24]">
              Se interrumpió la renderización de la estación
            </h1>
            <p className="text-sm text-[#6A6E78] leading-relaxed">
              Ocurrió un fallo inesperado en la interfaz. Puedes reintentar la vista actual sin reiniciar el proceso o recargar la estación de trabajo.
            </p>
          </div>

          <div className="rounded-lg border border-[#DEDAD0] bg-[#F1F0EA] px-3 py-2 text-xs font-mono text-[#191C24] break-words">
            {this.state.errorMessage}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="px-4 py-2 rounded-md bg-[#24406F] text-white text-sm font-medium hover:bg-[#1C3258] transition-colors"
            >
              Reintentar vista
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 rounded-md border border-[#DEDAD0] bg-[#FBFAF6] text-sm font-medium text-[#191C24] hover:bg-[#EAE7DF] transition-colors"
            >
              Recargar estación
            </button>
          </div>
        </div>
      </div>
    );
  }
}
