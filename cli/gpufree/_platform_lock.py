"""跨平台文件锁兼容层。

原项目仅支持 POSIX 的 ``fcntl.flock``。本模块在 Windows 上改用
``msvcrt.locking`` 实现等价的咨询锁，对上层暴露统一接口：

- ``lock_ex(target)``      阻塞式排他锁
- ``try_lock_ex(target)``  非阻塞式排他锁，失败时抛 ``BlockingIOError``
- ``unlock(target)``       释放锁

``target`` 既可以是整数文件描述符，也可以是 Python 文件对象。
"""

from __future__ import annotations

import os
import sys
import time


def _fd(target) -> int:
    """统一转成整数文件描述符。"""
    if hasattr(target, "fileno"):
        return target.fileno()
    return int(target)


if sys.platform == "win32":
    import msvcrt

    _LOCK_BYTES = 1  # 锁定文件起始的 1 个字节作为整文件锁的标志

    def _seek_start(fd: int) -> None:
        os.lseek(fd, 0, os.SEEK_SET)

    def lock_ex(target) -> None:
        fd = _fd(target)
        _seek_start(fd)
        # LK_LOCK 失败时内部会重试；外层再兜底，模拟阻塞获取语义
        for _ in range(600):
            try:
                msvcrt.locking(fd, msvcrt.LK_LOCK, _LOCK_BYTES)
                return
            except OSError:
                time.sleep(0.1)
        raise OSError("获取文件锁超时")

    def try_lock_ex(target) -> None:
        fd = _fd(target)
        _seek_start(fd)
        try:
            msvcrt.locking(fd, msvcrt.LK_NBLCK, _LOCK_BYTES)
        except OSError as exc:
            raise BlockingIOError(11, "资源暂时不可用") from exc

    def unlock(target) -> None:
        fd = _fd(target)
        _seek_start(fd)
        try:
            msvcrt.locking(fd, msvcrt.LK_UNLCK, _LOCK_BYTES)
        except OSError:
            pass

else:  # POSIX：保持原 fcntl 行为
    import fcntl

    def lock_ex(target) -> None:
        fcntl.flock(_fd(target), fcntl.LOCK_EX)

    def try_lock_ex(target) -> None:
        fcntl.flock(_fd(target), fcntl.LOCK_EX | fcntl.LOCK_NB)

    def unlock(target) -> None:
        fcntl.flock(_fd(target), fcntl.LOCK_UN)
