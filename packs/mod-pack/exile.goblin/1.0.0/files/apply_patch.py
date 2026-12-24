#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
eraTW 开除哥布林补丁 applier (2026-12-24)

用途：移除红魔馆的哥布林（路人），并停用所有委托哥布林的行动。
用法：
    python3 apply_patch.py <eraTW 游戏根目录>

特点：
- 只读/修改指定游戏根目录里的 ERB 文件，不会联网。
- 可重复运行；已打过的文件会跳过。
- 运行前自动备份到 <游戏根目录>/eraTW-开除哥布林备份_<时间戳>/
"""
import codecs
import datetime
import os
import re
import shutil
import sys

MARK = "[DSH补丁-哥布林]"

REL = [
    os.path.join("ERB", "MOVEMENTS", "物件関連", "MOB.ERB"),
    os.path.join("ERB", "コマンド関連", "COMF", "外出系", "COMF630 ホフゴブリンに依頼.ERB"),
    os.path.join("ERB", "コマンド関連", "COMF", "日常系", "COMF443 固有コマンド.ERB"),
    os.path.join("ERB", "キャラデータ", "Chara_data_15_咲夜.ERB"),
    os.path.join("ERB", "キャラデータ", "FUNCTION", "FChara_data_15_咲夜.ERB"),
    os.path.join("ERB", "口上・メッセージ関連", "個人口上", "015 Sakuya [咲夜]",
                 "TW咲夜逆輸入版", "M_KOJO_K15_functions.ERB"),
    os.path.join("ERB", "CASINO", "CASINO.ERB"),
    os.path.join("ERB", "MOVEMENTS", "自由行動", "FREE_ACT_15_みんなにお説教たいむ.ERB"),
]


def read_text(path):
    raw = open(path, "rb").read()
    bom = raw.startswith(codecs.BOM_UTF8)
    return raw.decode("utf-8-sig"), bom


def write_text(path, text, bom):
    data = text.encode("utf-8")
    if bom:
        data = codecs.BOM_UTF8 + data
    open(path, "wb").write(data)


def replace_once(s, old, new, label):
    if old not in s:
        raise RuntimeError("找不到替换目标（版本不同或已被其它补丁改过）：%s" % label)
    return s.replace(old, new, 1)


def sub_once(s, pattern, new, label):
    s2, n = re.subn(pattern, lambda m: new, s, count=1, flags=re.S)
    if n != 1:
        raise RuntimeError("找不到替换目标（版本不同或已被其它补丁改过）：%s" % label)
    return s2


def patch_mob(s):
    # 1) 红魔馆不再被当作有路人的地图
    if "SIF GROUPMATCH(ARG, 4, 9, 10)" not in s:
        s = replace_once(
            s,
            "SIF GROUPMATCH(ARG, 3, 4, 9, 10)",
            "SIF GROUPMATCH(ARG, 4, 9, 10) ;%s 红魔馆移出路人地图" % MARK,
            "MOB.ERB GET_EXISTMOB",
        )

    # 2) 即使旧存档里残留路人标记，也不把红魔馆当作“有路人/公共场合”
    if (MARK + " 红魔馆不再有路人") not in s:
        s = replace_once(
            s,
            "@WITH_MOB()\n#FUNCTION\nSIF AT_HOME(MASTER)",
            "@WITH_MOB()\n#FUNCTION\n;%s 红魔馆不再有路人\nSIF MAIN_MAP == 3\n\tRETURNF 0\nSIF AT_HOME(MASTER)" % MARK,
            "MOB.ERB WITH_MOB",
        )

    # 3) 移除“哥布林”这个名字来源
    if (MARK + " 红魔馆哥布林路人已移除") not in s:
        s = replace_once(
            s,
            "CASE 3\n\tLOCALS = 哥布林\nCASE 4",
            ";%s 红魔馆哥布林路人已移除\nCASE 4" % MARK,
            "MOB.ERB MOB_NAME CASE 3",
        )

    # 4) 红魔馆不再设置任何 場所_路人 标记
    if (MARK + " 只清空红魔馆路人标记") not in s:
        s = sub_once(
            s,
            r"@MOB_PLACE_3\n#DIM ROOM\n.*?(?=;-------------------------------------------------\n;路人のメッセージ)",
            "@MOB_PLACE_3\n#DIM ROOM\n;%s 只清空红魔馆路人标记，不再生成任何路人\n"
            "FOR LOCAL, MINROOM(), MAXROOM\n\tROOM = LOCAL %% 100\n"
            "\tROOMDATA:ROOM &= ~場所_路人\nNEXT\n" % MARK,
            "MOB.ERB MOB_PLACE_3",
        )

    # 5) 哥布林情景描写停用
    if (MARK + " 红魔馆哥布林已移除，不再显示情景") not in s:
        s = sub_once(
            s,
            r"@MOB_MESSAGE_3\n.*?(?=;-------------------------------------------------\n;路人のイベント)",
            "@MOB_MESSAGE_3\n;%s 红魔馆哥布林已移除，不再显示情景\nRETURN\n" % MARK,
            "MOB.ERB MOB_MESSAGE_3",
        )

    # 6) 公共场合阻止 + 厨房料理推荐停用
    if (MARK + " 红魔馆哥布林已移除：公共场合阻止与料理推荐停用") not in s:
        s = sub_once(
            s,
            r"@MOB_TURNENDEVENT_3\n.*?(?=;＝＝)",
            "@MOB_TURNENDEVENT_3\n;%s 红魔馆哥布林已移除：公共场合阻止与料理推荐停用\nRETURN\n" % MARK,
            "MOB.ERB MOB_TURNENDEVENT_3",
        )
    return s


def patch_comf630(s):
    if (MARK + " 委托服务关闭") not in s:
        s = replace_once(
            s,
            "@COM_ABLE630\n#LOCALSIZE 1\n#LOCALSSIZE 1\n",
            "@COM_ABLE630\n#LOCALSIZE 1\n#LOCALSSIZE 1\n"
            ";%s 委托服务关闭\nRETURN 0\n" % MARK,
            "COMF630 COM_ABLE630",
        )
    if (MARK + " COM630 停用") not in s:
        s = replace_once(
            s,
            "@COM630\nPRINTFORML 有什么要委托的么？",
            "@COM630\n;%s COM630 停用\nRETURN -1\nPRINTFORML 有什么要委托的么？" % MARK,
            "COMF630 COM630",
        )
    if (MARK + " HOBGOBLIN 停用") not in s:
        s = replace_once(
            s,
            "@HOBGOBLIN(ARG)\n#FUNCTION\n",
            "@HOBGOBLIN(ARG)\n#FUNCTION\n;%s HOBGOBLIN 停用\nRETURNF 0\n" % MARK,
            "COMF630 HOBGOBLIN",
        )
    return s


def patch_comf443(s):
    if (MARK + " 红魔馆出差服务停用") not in s:
        s = replace_once(
            s,
            "@UNIQUE_COM_红魔馆出差服务\nCALL SET_KOJO_COLOR([[咲夜]]) ;custom code",
            "@UNIQUE_COM_红魔馆出差服务\n;%s 红魔馆出差服务停用\nRETURN -1\nCALL SET_KOJO_COLOR([[咲夜]]) ;custom code" % MARK,
            "COMF443 UNIQUE_COM_红魔馆出差服务",
        )
    if (MARK + " 咲夜对话中的哥布林选项隐藏") not in s:
        s = replace_once(
            s,
            'CALL ASK_M("红魔馆出差服务",1,"请教清扫的秘诀",1,"没事",1)',
            'CALL ASK_M("红魔馆出差服务",-1,"请教清扫的秘诀",1,"没事",1) ;%s 咲夜对话中的哥布林选项隐藏' % MARK,
            "COMF443 与咲夜对话 ASK_M",
        )
    return s


def patch_chara15(s, fchara=False):
    if (MARK + " 红魔馆出差服务不可用") in s:
        return s
    if fchara:
        new_block = (
            "CASE OBJKEY_固有指令実行可能\n"
            "\t;%s 红魔馆出差服务（委托哥布林）不可用\n"
            "\tIF 成人再教育插件开关 == 1\n"
            "\t\tRETURNF \"1\"\n"
            "\tENDIF\n\n" % MARK
        )
    else:
        new_block = (
            "CASE OBJKEY_固有指令実行可能\n"
            "\t;%s 红魔馆出差服务（委托哥布林）不可用\n"
            "\tIF 成人再教育插件开关 == 1\n"
            "\t\tCALLF MAKE_INT(V_NAME, 1)\n"
            "\tENDIF\n\n" % MARK
        )
    return sub_once(
        s,
        r"CASE OBJKEY_固有指令実行可能\n.*?(?=;料理関連)",
        new_block,
        "Chara_data_15 固有指令実行可能",
    )


def patch_k15_funcs(s):
    if (MARK + " TW咲夜哥布林选项隐藏") not in s:
        s = replace_once(
            s,
            'CALL ASK_M("别问了", 1, "打扫服务", !TFLAG:上门清扫, "浇水服务", ITEM:150)',
            'CALL ASK_M("别问了", 1, "打扫服务", -1, "浇水服务", -1) ;%s TW咲夜哥布林选项隐藏' % MARK,
            "TW咲夜 K15_SDM_SERVICES",
        )
    return s


def patch_casino(s):
    lines = s.split("\n")
    out = []
    inserted = False
    for line in lines:
        if ("哥布林到家服务" in line) or ("哥布林代理浇水服务" in line) or ("哥布林外出清扫服务" in line):
            if not inserted:
                out.append("\t\t\t;%s 哥布林到家服务宣传已移除" % MARK)
                inserted = True
            continue
        out.append(line)
    return "\n".join(out)


def patch_free_act(s):
    if (MARK + " 说教路人不含哥布林") not in s:
        s = replace_once(
            s,
            '路人 = %TEXTR("女仆妖精/哥布林/")%',
            '路人 = 女仆妖精 ;%s 说教路人不含哥布林' % MARK,
            "FREE_ACT_15 路人",
        )
    return s


PATCHERS = {
    REL[0]: patch_mob,
    REL[1]: patch_comf630,
    REL[2]: patch_comf443,
    REL[3]: lambda s: patch_chara15(s, fchara=False),
    REL[4]: lambda s: patch_chara15(s, fchara=True),
    REL[5]: patch_k15_funcs,
    REL[6]: patch_casino,
    REL[7]: patch_free_act,
}


def main():
    if len(sys.argv) != 2:
        print("用法: python3 apply_patch.py <eraTW 游戏根目录>")
        return 2
    root = os.path.abspath(sys.argv[1])
    if not os.path.isdir(os.path.join(root, "ERB")):
        print("错误：%s 下找不到 ERB 目录，请指定 eraTW 根目录。" % root)
        return 2

    backup_dir = os.path.join(
        root, "eraTW-开除哥布林备份_" + datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    )
    changed = 0
    missing = []
    for rel in REL:
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            missing.append(rel)
            continue
        text, bom = read_text(path)
        new_text = PATCHERS[rel](text)
        if new_text != text:
            os.makedirs(backup_dir, exist_ok=True)
            dst = os.path.join(backup_dir, rel)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(path, dst)
            write_text(path, new_text, bom)
            changed += 1
        else:
            print("已是最新，跳过：%s" % rel)
    if missing:
        print("以下文件不存在，无法打补丁：")
        for m in missing:
            print("  " + m)
        return 1
    print("完成：修改 %d 个文件。" % changed)
    if changed:
        print("备份目录：%s" % backup_dir)
    print("请完全退出游戏后重新启动、读档。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
