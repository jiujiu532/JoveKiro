//! 导入批次元数据（轻量 JSON，不含 token/secret）
//!
//! 与凭据上的 `import_batch_id` 字段配合：本文件只存批次汇总，账号明细从凭据池聚合。

use chrono::Utc;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

static PERSIST_SEQUENCE: AtomicU64 = AtomicU64::new(0);

/// 默认文件名（相对 credentials 目录）
pub const IMPORT_BATCHES_FILE: &str = "import_batches.json";

pub fn default_path_in(cache_dir: &std::path::Path) -> PathBuf {
    cache_dir.join(IMPORT_BATCHES_FILE)
}

/// 单条导入批次记录（无敏感字段）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportBatchRecord {
    pub batch_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub created_at: String,
    /// completed | partial | failed | cancelled
    #[serde(default = "default_status")]
    pub status: String,
    #[serde(default)]
    pub total_count: usize,
    #[serde(default)]
    pub success_count: usize,
    #[serde(default)]
    pub duplicate_count: usize,
    #[serde(default)]
    pub failed_count: usize,
    #[serde(default)]
    pub rolled_back_count: usize,
}

fn default_status() -> String {
    "completed".to_string()
}

impl ImportBatchRecord {
    pub fn new(batch_id: String, label: Option<String>, total: usize) -> Self {
        Self {
            batch_id,
            label,
            created_at: Utc::now().to_rfc3339(),
            status: "running".to_string(),
            total_count: total,
            success_count: 0,
            duplicate_count: 0,
            failed_count: 0,
            rolled_back_count: 0,
        }
    }

    pub fn finalize(
        &mut self,
        success: usize,
        duplicate: usize,
        failed: usize,
        rolled_back: usize,
        cancelled: bool,
    ) {
        self.success_count = success;
        self.duplicate_count = duplicate;
        self.failed_count = failed;
        self.rolled_back_count = rolled_back;
        self.status = if cancelled {
            "cancelled".to_string()
        } else if failed == 0 && success + duplicate > 0 {
            "completed".to_string()
        } else if success + duplicate == 0 {
            "failed".to_string()
        } else {
            "partial".to_string()
        };
    }
}

/// 导入批次注册表
pub struct ImportBatchManager {
    batches: Mutex<Vec<ImportBatchRecord>>,
    /// 串行化快照和磁盘替换，避免旧快照覆盖后来的批次写入。
    persist_lock: Mutex<()>,
    path: Option<PathBuf>,
}

impl ImportBatchManager {
    pub fn new(path: Option<PathBuf>) -> Self {
        if let Some(path) = &path {
            let backup = path.with_extension("json.bak");
            if !path.exists() && backup.exists() {
                if let Err(error) = std::fs::rename(&backup, path) {
                    tracing::warn!("恢复 import_batches.json 备份失败: {}", error);
                }
            } else if path.exists() && backup.exists() {
                if let Err(error) = std::fs::remove_file(&backup) {
                    tracing::warn!("清理陈旧 import_batches.json 备份失败: {}", error);
                }
            }
        }
        let batches = path
            .as_ref()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|s| serde_json::from_str::<Vec<ImportBatchRecord>>(&s).ok())
            .unwrap_or_default();
        Self {
            batches: Mutex::new(batches),
            persist_lock: Mutex::new(()),
            path,
        }
    }

    pub fn list(&self) -> Vec<ImportBatchRecord> {
        let mut items = self.batches.lock().clone();
        // 新批次在前
        items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        items
    }

    pub fn get(&self, batch_id: &str) -> Option<ImportBatchRecord> {
        self.batches
            .lock()
            .iter()
            .find(|b| b.batch_id == batch_id)
            .cloned()
    }

    /// 开始新批次：写入 running 状态
    pub fn start_batch(
        &self,
        batch_id: String,
        label: Option<String>,
        total: usize,
    ) -> ImportBatchRecord {
        let record = ImportBatchRecord::new(batch_id, label, total);
        {
            let mut batches = self.batches.lock();
            // 同 id 覆盖（极少见）
            if let Some(pos) = batches.iter().position(|b| b.batch_id == record.batch_id) {
                batches[pos] = record.clone();
            } else {
                batches.push(record.clone());
            }
        }
        if let Err(e) = self.persist() {
            tracing::warn!("写入 import_batches.json 失败: {}", e);
        }
        record
    }

    pub fn finalize_batch(
        &self,
        batch_id: &str,
        success: usize,
        duplicate: usize,
        failed: usize,
        rolled_back: usize,
        cancelled: bool,
    ) {
        {
            let mut batches = self.batches.lock();
            if let Some(b) = batches.iter_mut().find(|b| b.batch_id == batch_id) {
                b.finalize(success, duplicate, failed, rolled_back, cancelled);
            } else {
                let mut rec = ImportBatchRecord::new(batch_id.to_string(), None, success + failed);
                rec.finalize(success, duplicate, failed, rolled_back, cancelled);
                batches.push(rec);
            }
        }
        if let Err(e) = self.persist() {
            tracing::warn!("更新 import_batches.json 失败: {}", e);
        }
    }

    fn persist(&self) -> anyhow::Result<()> {
        let Some(path) = &self.path else {
            return Ok(());
        };
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        // 必须先获取写锁再快照，否则较早调用可能在较晚调用后把旧快照写回磁盘。
        let _persist_guard = self.persist_lock.lock();
        let snapshot = self.batches.lock().clone();
        let json = serde_json::to_string_pretty(&snapshot)?;
        let sequence = PERSIST_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let tmp = path.with_extension(format!(
            "json.tmp.{}.{}",
            std::process::id(),
            sequence
        ));
        let backup = path.with_extension("json.bak");

        if let Err(error) = std::fs::write(&tmp, json) {
            let _ = std::fs::remove_file(&tmp);
            return Err(error.into());
        }
        if !path.exists() {
            if let Err(error) = std::fs::rename(&tmp, path) {
                let _ = std::fs::remove_file(&tmp);
                return Err(error.into());
            }
            return Ok(());
        }

        // 上次进程在新文件落位后崩溃时可能留下 backup；目标仍存在时可安全清理。
        if backup.exists() {
            if let Err(error) = std::fs::remove_file(&backup) {
                let _ = std::fs::remove_file(&tmp);
                return Err(error.into());
            }
        }
        if let Err(error) = std::fs::rename(path, &backup) {
            let _ = std::fs::remove_file(&tmp);
            return Err(error.into());
        }
        if let Err(error) = std::fs::rename(&tmp, path) {
            let restore_result = std::fs::rename(&backup, path);
            let _ = std::fs::remove_file(&tmp);
            if let Err(restore_error) = restore_result {
                return Err(anyhow::anyhow!(
                    "替换 import_batches.json 失败: {}; 恢复备份失败: {}",
                    error,
                    restore_error
                ));
            }
            return Err(error.into());
        }
        if let Err(error) = std::fs::remove_file(&backup) {
            tracing::warn!("清理 import_batches.json 备份失败: {}", error);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn start_finalize_and_reload() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("kiro_import_batches_{}", stamp));
        let _ = std::fs::create_dir_all(&dir);
        let path = default_path_in(&dir);

        let mgr = ImportBatchManager::new(Some(path.clone()));
        mgr.start_batch("b1".into(), Some("test".into()), 3);
        mgr.finalize_batch("b1", 2, 1, 0, 0, false);

        let reloaded = ImportBatchManager::new(Some(path));
        let b = reloaded.get("b1").expect("batch");
        assert_eq!(b.success_count, 2);
        assert_eq!(b.duplicate_count, 1);
        assert_eq!(b.status, "completed");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn concurrent_start_and_finalize_persist_all_batches() {
        use std::sync::Arc;
        use std::thread;

        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("kiro_import_batches_concurrent_{}", stamp));
        std::fs::create_dir_all(&dir).unwrap();
        let path = default_path_in(&dir);
        let manager = Arc::new(ImportBatchManager::new(Some(path.clone())));

        let handles: Vec<_> = (0..16)
            .map(|index| {
                let manager = Arc::clone(&manager);
                thread::spawn(move || {
                    let id = format!("batch-{}", index);
                    manager.start_batch(id.clone(), None, 1);
                    manager.finalize_batch(&id, 1, 0, 0, 0, false);
                })
            })
            .collect();
        for handle in handles {
            handle.join().unwrap();
        }

        let reloaded = ImportBatchManager::new(Some(path.clone()));
        let batches = reloaded.list();
        assert_eq!(batches.len(), 16);
        assert!(batches.iter().all(|batch| batch.status == "completed"));
        assert!(serde_json::from_str::<serde_json::Value>(&std::fs::read_to_string(&path).unwrap())
            .unwrap()
            .is_array());
        let files: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert!(files.iter().all(|name| !name.contains(".tmp.") && !name.ends_with(".bak")));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn overwrite_existing_file_keeps_json_and_no_backup() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("kiro_import_batches_overwrite_{}", stamp));
        std::fs::create_dir_all(&dir).unwrap();
        let path = default_path_in(&dir);
        let manager = ImportBatchManager::new(Some(path.clone()));

        manager.start_batch("overwrite".into(), None, 1);
        manager.finalize_batch("overwrite", 1, 0, 0, 0, false);

        assert!(path.exists());
        assert!(serde_json::from_str::<serde_json::Value>(&std::fs::read_to_string(&path).unwrap())
            .unwrap()
            .is_array());
        assert!(!path.with_extension("json.bak").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn finalize_partial_status() {
        let mgr = ImportBatchManager::new(None);
        mgr.start_batch("b2".into(), None, 4);
        mgr.finalize_batch("b2", 1, 0, 2, 1, false);
        let b = mgr.get("b2").unwrap();
        assert_eq!(b.status, "partial");
        assert_eq!(b.rolled_back_count, 1);
    }
}
