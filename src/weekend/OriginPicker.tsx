import React, { useRef, useState } from "react";
import { Modal, ScrollView, TextInput, View } from "react-native";
import { PaperSafeAreaView, Text } from "../components/Paper";
import { Button, Card, s } from "./ui";
import { places } from "./api";
import type { Place } from "./model";
import { weekendError } from "./errors";
export function OriginPicker({
  onSelect,
  onClose,
}: {
  onSelect: (place: Place) => void;
  onClose: () => void;
}) {
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  async function search() {
    const key = keyword.trim();
    if (key.length < 2) {
      setError("请输入至少两个字，例如城市＋地铁站、商场或街道。");
      return;
    }
    const id = ++request.current;
    setBusy(true);
    setError("");
    setResults([]);
    try {
      const rows = await places(key, "");
      if (request.current !== id) return;
      setResults(
        rows.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)),
      );
      if (!rows.length) setError("没有找到地点，试试加上城市和具体地点名称。");
    } catch (e) {
      if (request.current === id) setError(weekendError(e));
    } finally {
      if (request.current === id) setBusy(false);
    }
  }
  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <PaperSafeAreaView>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.page}
        >
          <Button title="‹ 返回出发位置" secondary onPress={onClose} />
          <Text style={s.heading}>手动选择出发位置</Text>
          <Text style={s.body}>
            搜索城市＋地点，再点选高德结果。不需要位置权限，附近范围将以此处为中心。
          </Text>
          <TextInput
            accessibilityLabel="手动出发地点"
            placeholder="例如：杭州 武林广场地铁站"
            style={s.input}
            value={keyword}
            onChangeText={(v) => {
              setKeyword(v);
              setResults([]);
              setError("");
              request.current++;
              setBusy(false);
            }}
            onSubmitEditing={() => {
              void search();
            }}
          />
          <Button
            title="搜索出发地点"
            busy={busy}
            onPress={() => {
              void search();
            }}
          />
          {!!error && <Text style={s.error}>{error}</Text>}
          {results.map((p) => (
            <Card key={p.id}>
              <Text style={s.heading}>{p.name}</Text>
              <Text style={s.body}>{p.address}</Text>
              <Button
                title={`从${p.name}出发`}
                secondary
                onPress={() => onSelect(p)}
              />
            </Card>
          ))}
        </ScrollView>
      </PaperSafeAreaView>
    </Modal>
  );
}
