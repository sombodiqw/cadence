//! Memory telemetry via Win32 `K32GetProcessMemoryInfo` (`PROCESS_MEMORY_COUNTERS_EX2`).
//! Zero allocations per sample.

use windows::Win32::System::ProcessStatus::{
    K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX2,
};
use windows::Win32::System::Threading::GetCurrentProcess;

#[derive(Debug, Clone, Copy, Default)]
pub struct RamStats {
    /// Task Manager "Memory" equivalent (bytes).
    pub private_working_set_bytes: usize,
    /// Commit charge / private usage (bytes).
    pub private_usage_bytes: usize,
    /// Total working set including shared DLL pages (bytes).
    pub working_set_bytes: usize,
}

impl RamStats {
    pub fn sample() -> Self {
        let mut counters = PROCESS_MEMORY_COUNTERS_EX2::default();
        let size = core::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32;
        let ok = unsafe {
            K32GetProcessMemoryInfo(
                GetCurrentProcess(),
                &mut counters as *mut PROCESS_MEMORY_COUNTERS_EX2 as *mut PROCESS_MEMORY_COUNTERS,
                size,
            )
            .as_bool()
        };
        if ok {
            Self {
                private_working_set_bytes: counters.PrivateWorkingSetSize,
                private_usage_bytes: counters.PrivateUsage,
                working_set_bytes: counters.WorkingSetSize,
            }
        } else {
            Self::default()
        }
    }

    pub fn private_working_set_mb(self) -> f64 {
        self.private_working_set_bytes as f64 / (1024.0 * 1024.0)
    }

    pub fn private_usage_mb(self) -> f64 {
        self.private_usage_bytes as f64 / (1024.0 * 1024.0)
    }

    pub fn working_set_mb(self) -> f64 {
        self.working_set_bytes as f64 / (1024.0 * 1024.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn samples_non_zero_process_memory() {
        let stats = RamStats::sample();
        assert!(stats.private_working_set_bytes > 0);
        assert!(stats.private_usage_bytes > 0);
        assert!(stats.working_set_bytes > 0);
    }
}
