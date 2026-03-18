import React from "react";
import { Redirect } from "wouter";
import { useAuth } from "@/hooks/use-auth";

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isLoading, isAuthenticated } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-primary rounded-full border-t-transparent" />
      </div>
    );
  }

  if (!isAuthenticated) return <Redirect to="/login" />;

  return <>{children}</>;
}

