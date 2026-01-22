"use client";

import React, { Component, ErrorInfo, ReactNode } from "react";
import { Button } from "./ui/button";
import { AlertCircle } from "lucide-react";
import * as Sentry from "@sentry/nextjs";

interface Props {
  children?: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error:", error, errorInfo);

    // Send error to Sentry
    Sentry.captureException(error, {
      extra: {
        componentStack: errorInfo.componentStack,
      },
    });
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: undefined });
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="flex flex-col items-center justify-center min-h-[400px] p-6 text-center space-y-4 border rounded-lg bg-destructive/5 border-destructive/20">
          <AlertCircle className="w-12 h-12 text-destructive" />
          <h2 className="text-2xl font-bold">Xatolik yuz berdi</h2>
          <p className="text-muted-foreground max-w-md">
            {this.state.error?.message || "Kutilmagan xatolik yuz berdi. Iltimos, qayta urinib ko'ring."}
          </p>
          <div className="flex gap-2">
            <Button
              onClick={this.handleReset}
              variant="outline"
            >
              Qayta urinish
            </Button>
            <Button
              onClick={() => window.location.reload()}
              variant="default"
            >
              Sahifani yangilash
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

