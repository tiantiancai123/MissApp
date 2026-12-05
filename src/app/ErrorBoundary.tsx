import React, { Component, type ReactNode } from 'react';
import { StyleSheet, View } from "react-native";
import { Text } from "../components/Paper";
import { C } from '../lib/theme';
import { captureException } from '../lib/monitoring';

type State = { hasError: boolean; error: string };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, error: '' };

  static getDerivedStateFromError(err: Error): State {
    return { hasError: true, error: String(err) };
  }

  componentDidCatch(error: Error): void {
    captureException(error, { tags: { source: 'react-error-boundary' } });
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <View style={styles.fallback}>
          <Text style={styles.title}>应用出错了</Text>
          <Text style={styles.body} selectable>{this.state.error}</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  fallback: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    backgroundColor: "transparent",
  },
  title: { fontSize: 18, fontWeight: '700', marginBottom: 12, color: C.danger },
  body: { fontSize: 14, color: '#444', textAlign: 'center' },
});
