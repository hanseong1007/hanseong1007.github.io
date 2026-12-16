"""tabs.json 저장/복원과 탭 목록 편집."""
from __future__ import annotations

import json

import pytest

from folder_tab_explorer import store as store_module
from folder_tab_explorer.store import TabStore


def test_first_run_creates_default_tabs(config_home):
    st = TabStore()
    assert [tab.name for tab in st.tabs] == ["바탕화면", "문서", "다운로드"]
    saved = config_home / "tabs.json"
    assert saved.is_file()
    data = json.loads(saved.read_text(encoding="utf-8"))
    assert len(data["tabs"]) == 3
    assert data["tabs"][0]["name"] == "바탕화면"
    assert st.loaded_from_disk is False


def test_default_tabs_point_to_existing_folders(config_home):
    st = TabStore()
    for tab in st.tabs:
        assert tab.path
        assert tab.id
        assert tab.color.startswith("#")


def test_add_tab_is_saved_immediately(config_home, tmp_path):
    st = TabStore()
    folder = tmp_path / "경덕농수산"
    folder.mkdir()
    tab = st.add("경덕농수산", str(folder), color="#107C10")
    assert st.tabs[-1].id == tab.id
    reloaded = json.loads((config_home / "tabs.json").read_text(encoding="utf-8"))
    assert reloaded["tabs"][-1]["name"] == "경덕농수산"
    assert reloaded["tabs"][-1]["path"] == str(folder)
    assert reloaded["tabs"][-1]["color"] == "#107C10"


def test_rename_tab_persists(config_home):
    st = TabStore()
    tab = st.tabs[0]
    assert st.rename(tab.id, "구례축협") is True
    assert TabStore().tabs[0].name == "구례축협"


def test_change_path_and_color_persist(config_home, tmp_path):
    st = TabStore()
    tab = st.tabs[1]
    target = tmp_path / "구례농협"
    target.mkdir()
    assert st.set_path(tab.id, str(target)) is True
    assert st.set_color(tab.id, "#C42B1C") is True
    reloaded = TabStore()
    assert reloaded.get(tab.id).path == str(target)
    assert reloaded.get(tab.id).last_path == str(target)
    assert reloaded.get(tab.id).color == "#C42B1C"


def test_move_tab_left_and_right(config_home):
    st = TabStore()
    first, second, third = [tab.id for tab in st.tabs]
    assert st.move(third, -1) is True
    assert [tab.id for tab in st.tabs] == [first, third, second]
    assert st.move(first, 1) is True
    assert [tab.id for tab in st.tabs] == [third, first, second]
    assert st.move(first, -5) is False
    assert st.move(second, 3) is False
    assert [tab.id for tab in TabStore().tabs] == [third, first, second]


def test_remove_tab_persists(config_home):
    st = TabStore()
    removed_id = st.tabs[1].id
    assert st.remove(removed_id) is True
    assert len(st.tabs) == 2
    assert removed_id not in [tab.id for tab in TabStore().tabs]
    assert st.remove("없는탭") is False


def test_settings_and_last_path_persist(config_home):
    st = TabStore()
    tab = st.tabs[0]
    st.set_last_path(tab.id, "/tmp/어딘가")
    st.set_setting("preview_visible", False)
    st.set_setting("sort_column", 3)
    reloaded = TabStore()
    assert reloaded.get(tab.id).last_path == "/tmp/어딘가"
    assert reloaded.get_setting("preview_visible") is False
    assert reloaded.get_setting("sort_column") == 3


def test_corrupt_file_falls_back_to_defaults(config_home):
    config_home.mkdir(parents=True, exist_ok=True)
    (config_home / "tabs.json").write_text("{ 이건 JSON 이 아님", encoding="utf-8")
    st = TabStore()
    assert len(st.tabs) == 3
    # 다시 쓸 수 있는 파일로 복구된다
    json.loads((config_home / "tabs.json").read_text(encoding="utf-8"))


def test_empty_tab_list_is_refilled(config_home):
    config_home.mkdir(parents=True, exist_ok=True)
    (config_home / "tabs.json").write_text(json.dumps({"version": 1, "tabs": []}), encoding="utf-8")
    st = TabStore()
    assert len(st.tabs) == 3


def test_env_override_path(config_home, monkeypatch):
    custom = config_home.parent / "다른곳"
    monkeypatch.setenv("FOLDER_TAB_EXPLORER_CONFIG", str(custom))
    st = TabStore()
    st.save()
    assert (custom / "tabs.json").is_file()


@pytest.mark.parametrize(
    "value,name",
    [("#0067C0", "파랑"), ("#107C10", "초록"), ("#C42B1C", "빨강"), ("#123456", "#123456")],
)
def test_color_name(value, name):
    assert store_module.color_name(value) == name
