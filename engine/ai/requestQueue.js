/**
 * Request Queue Manager for Ollama
 * Manages separate queues for different priority levels
 */

class RequestQueue {
    constructor() {
        // Separate queues for different priorities
        this.queues = {
            high: [],      // Chat requests - highest priority
            normal: [],    // Summary, insights - normal priority
            low: []        // Background tasks - lowest priority
        };
        this.isProcessing = false;
    }

    /**
     * Add a request to the queue
     * @param {Function} requestFn - The async function to execute
     * @param {string} priority - 'high', 'normal', or 'low'
     * @returns {Promise} - Resolves when request completes
     */
    enqueue(requestFn, priority = 'normal') {
        return new Promise((resolve, reject) => {
            const queueItem = { requestFn, resolve, reject };

            if (!this.queues[priority]) {
                priority = 'normal';
            }

            this.queues[priority].push(queueItem);
            console.log(`[Queue] Added ${priority} priority request. Queue sizes: high=${this.queues.high.length}, normal=${this.queues.normal.length}, low=${this.queues.low.length}`);

            // Start processing if not already running
            if (!this.isProcessing) {
                this.processNext();
            }
        });
    }

    /**
     * Process the next request in queue (priority: high > normal > low)
     */
    async processNext() {
        if (this.isProcessing) return;

        // Get next request by priority
        let queueItem = null;
        let queueName = null;

        if (this.queues.high.length > 0) {
            queueItem = this.queues.high.shift();
            queueName = 'high';
        } else if (this.queues.normal.length > 0) {
            queueItem = this.queues.normal.shift();
            queueName = 'normal';
        } else if (this.queues.low.length > 0) {
            queueItem = this.queues.low.shift();
            queueName = 'low';
        }

        if (!queueItem) {
            console.log("[Queue] No more requests to process");
            return;
        }

        this.isProcessing = true;
        console.log(`[Queue] Processing ${queueName} priority request...`);

        try {
            const result = await queueItem.requestFn();
            queueItem.resolve(result);
        } catch (error) {
            queueItem.reject(error);
        } finally {
            this.isProcessing = false;
            console.log(`[Queue] Finished ${queueName} priority request`);

            // Process next request
            if (this.hasRequests()) {
                setImmediate(() => this.processNext());
            }
        }
    }

    /**
     * Check if there are any pending requests
     */
    hasRequests() {
        return this.queues.high.length > 0 ||
               this.queues.normal.length > 0 ||
               this.queues.low.length > 0;
    }

    /**
     * Clear all requests in a specific queue
     */
    clearQueue(priority) {
        if (this.queues[priority]) {
            const count = this.queues[priority].length;
            this.queues[priority] = [];
            console.log(`[Queue] Cleared ${count} ${priority} priority requests`);
        }
    }

    /**
     * Get queue status
     */
    getStatus() {
        return {
            isProcessing: this.isProcessing,
            high: this.queues.high.length,
            normal: this.queues.normal.length,
            low: this.queues.low.length
        };
    }
}

module.exports = new RequestQueue();
