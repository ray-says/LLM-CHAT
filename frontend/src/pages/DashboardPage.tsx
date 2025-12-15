import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import Lottie from "lottie-react";

// ===== SNAKE GAME COMPONENT =====
function SnakeGame() {
  const GRID_SIZE = 14;  // Square grid
  const CELL_SIZE = 18;
  const BASE_SPEED = 200;
  const MIN_SPEED = 80;
  
  type Position = { x: number; y: number };
  
  const [snake, setSnake] = useState<Position[]>([{ x: 7, y: 7 }]);
  const [food, setFood] = useState<Position>({ x: 10, y: 7 });
  const [direction, setDirection] = useState<Position>({ x: 1, y: 0 });
  const [gameOver, setGameOver] = useState(false);
  const [score, setScore] = useState(0);
  const [started, setStarted] = useState(false);
  
  // Speed increases with score: starts at 200ms, decreases by 10ms per food eaten, min 80ms
  const getSpeed = () => Math.max(MIN_SPEED, BASE_SPEED - Math.floor(score / 10) * 10);
  
  const generateFood = useCallback((): Position => {
    return {
      x: Math.floor(Math.random() * GRID_SIZE),
      y: Math.floor(Math.random() * GRID_SIZE),
    };
  }, []);
  
  const resetGame = () => {
    setSnake([{ x: 7, y: 7 }]);
    setFood(generateFood());
    setDirection({ x: 1, y: 0 });
    setGameOver(false);
    setScore(0);
    setStarted(true);
  };
  
  // Handle keyboard input
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!started || gameOver) return;
      
      switch (e.key) {
        case 'ArrowUp':
          if (direction.y !== 1) setDirection({ x: 0, y: -1 });
          break;
        case 'ArrowDown':
          if (direction.y !== -1) setDirection({ x: 0, y: 1 });
          break;
        case 'ArrowLeft':
          if (direction.x !== 1) setDirection({ x: -1, y: 0 });
          break;
        case 'ArrowRight':
          if (direction.x !== -1) setDirection({ x: 1, y: 0 });
          break;
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [direction, started, gameOver]);
  
  // Game loop
  useEffect(() => {
    if (!started || gameOver) return;
    
    const moveSnake = () => {
      setSnake((prev) => {
        const newHead = {
          x: (prev[0].x + direction.x + GRID_SIZE) % GRID_SIZE,
          y: (prev[0].y + direction.y + GRID_SIZE) % GRID_SIZE,
        };
        
        // Check self collision
        if (prev.some((seg) => seg.x === newHead.x && seg.y === newHead.y)) {
          setGameOver(true);
          return prev;
        }
        
        const newSnake = [newHead, ...prev];
        
        // Check food collision
        if (newHead.x === food.x && newHead.y === food.y) {
          setScore((s) => s + 10);
          setFood(generateFood());
        } else {
          newSnake.pop();
        }
        
        return newSnake;
      });
    };
    
    const interval = setInterval(moveSnake, getSpeed());
    return () => clearInterval(interval);
  }, [direction, started, gameOver, food, generateFood, score]);
  
  return (
    <div className="snake-game">
      <div className="snake-header">
        <span className="snake-title">🐍 Snake</span>
        <div className="snake-controls">
          <span className="snake-score">Score: {score}</span>
          {(!started || gameOver) && (
            <button className="snake-start-btn" onClick={resetGame}>
              {gameOver ? '🔄 Retry' : '▶ Start'}
            </button>
          )}
        </div>
      </div>
      
      <div 
        className="snake-grid"
        style={{ 
          width: GRID_SIZE * CELL_SIZE, 
          height: GRID_SIZE * CELL_SIZE,
          display: 'grid',
          gridTemplateColumns: `repeat(${GRID_SIZE}, ${CELL_SIZE}px)`,
        }}
      >
        {Array.from({ length: GRID_SIZE * GRID_SIZE }).map((_, i) => {
          const x = i % GRID_SIZE;
          const y = Math.floor(i / GRID_SIZE);
          const isSnake = snake.some((s) => s.x === x && s.y === y);
          const isHead = snake[0]?.x === x && snake[0]?.y === y;
          const isFood = food.x === x && food.y === y;
          
          return (
            <div
              key={i}
              className={`snake-cell ${isHead ? 'snake-head' : isSnake ? 'snake-body' : ''} ${isFood ? 'snake-food' : ''}`}
            />
          );
        })}
      </div>
      
      {gameOver && <p className="snake-hint">Game Over!</p>}
      {started && !gameOver && <p className="snake-hint">↑ ↓ ← → to play</p>}
    </div>
  );
}
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import dashboardAnim from "../assets/dashboard.json";
import "./DashboardPage.css";

interface TestResult {
  id: string;
  category: string;
  input: string;
  expectedTool: string;
  expectedIntent: string;
  actualTool: string;
  actualIntent: string;
  passed: boolean;
  latency: number;
  confidence?: number;
}

interface CategoryAccuracy {
  accuracy: number;
  passed: number;
  total: number;
}

interface Metrics {
  overallAccuracy: number;
  totalTests: number;
  passed: number;
  failed: number;
  categoryAccuracy: Record<string, CategoryAccuracy>;
  avgLatency: number;
  totalTime: number;
}

interface EvaluationData {
  results: TestResult[];
  metrics: Metrics;
  timestamp: string;
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<EvaluationData | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Hide body scroll when loading
  useEffect(() => {
    if (loading) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [loading]);

  const runEvaluation = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/evaluation/run", { method: "POST" });
      if (!res.ok) throw new Error("Evaluation failed");
      const result = await res.json();
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const categoryChartData = data
    ? Object.entries(data.metrics.categoryAccuracy).map(([name, val]) => ({
        name: name.charAt(0).toUpperCase() + name.slice(1),
        accuracy: val.accuracy,
        passed: val.passed,
        failed: val.total - val.passed,
      }))
    : [];

  const pieData = data
    ? [
        { name: "Passed", value: data.metrics.passed },
        { name: "Failed", value: data.metrics.failed },
      ]
    : [];

  return (
    <div className="dashboard">
      <header className="dashboard-header">
        <div className="header-left">
          <h1>Evaluation Dashboard</h1>
          <span className="subtitle">LLM Tool Routing Analysis</span>
        </div>
        <div className="header-actions">
          <button className="btn-secondary" onClick={() => navigate("/chat")}>
            ← Back to Chat
          </button>
          <button
            className="btn-primary"
            onClick={runEvaluation}
            disabled={loading}
          >
            {loading ? "Running..." : "Run Evaluation"}
          </button>
        </div>
      </header>

      {error && <div className="error-banner">{error}</div>}

      {loading && (
        <div className="loading-overlay">
          <div className="loader"></div>
          <p>Running 40 test cases...</p>
          <SnakeGame />
        </div>
      )}

      {!data && !loading && (
        <div className="empty-state">
          <div className="empty-icon">
            <Lottie animationData={dashboardAnim} loop style={{ width: 64, height: 64 }} />
          </div>
          <h2>No Evaluation Data</h2>
          <p>Click "Run Evaluation" to test the LLM router with 40 test cases</p>
        </div>
      )}

      {data && (
        <>
          {/* Metric Cards */}
          <div className="metrics-grid">
            <div className="metric-card primary">
              <div className="metric-value">{data.metrics.overallAccuracy}%</div>
              <div className="metric-label">Overall Accuracy</div>
            </div>
            <div className="metric-card">
              <div className="metric-value success">{data.metrics.passed}</div>
              <div className="metric-label">Passed</div>
            </div>
            <div className="metric-card">
              <div className="metric-value danger">{data.metrics.failed}</div>
              <div className="metric-label">Failed</div>
            </div>
            <div className="metric-card">
              <div className="metric-value">{data.metrics.avgLatency}ms</div>
              <div className="metric-label">Avg Latency</div>
            </div>
          </div>

          {/* Charts Row */}
          <div className="charts-row">
            <div className="chart-card">
              <h3>Category Accuracy</h3>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={categoryChartData} margin={{ top: 20, right: 40, left: 0, bottom: 5 }} barCategoryGap="40%">
                  <CartesianGrid strokeDasharray="3 3" stroke="#222" vertical={false} />
                  <XAxis dataKey="name" stroke="#555" axisLine={false} tickLine={false} fontSize={12} />
                  <YAxis stroke="#555" axisLine={false} tickLine={false} domain={[0, 100]} fontSize={12} />
                  <Tooltip
                    contentStyle={{ background: "#111", border: "1px solid #333", borderRadius: 8 }}
                    labelStyle={{ color: "#fff" }}
                    cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                  />
                  <Bar dataKey="accuracy" fill="#22c55e" radius={[4, 4, 0, 0]} maxBarSize={50} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="chart-card">
              <h3>Pass/Fail Distribution</h3>
              <ResponsiveContainer width="100%" height={280}>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={100}
                    paddingAngle={5}
                    dataKey="value"
                    label={({ name, value }) => `${name}: ${value}`}
                  >
                    <Cell fill="#10b981" />
                    <Cell fill="#ef4444" />
                  </Pie>
                  <Legend />
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Results Table */}
          <div className="table-card">
            <h3>Test Results</h3>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Input</th>
                    <th>Expected</th>
                    <th>Actual</th>
                    <th>Latency</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((r) => (
                    <tr key={r.id} className={r.passed ? "row-pass" : "row-fail"}>
                      <td className="cell-id">{r.id}</td>
                      <td className="cell-input">{r.input}</td>
                      <td>
                        <span className="badge badge-expected">{r.expectedTool}</span>
                      </td>
                      <td>
                        <span className={`badge ${r.passed ? "badge-pass" : "badge-fail"}`}>
                          {r.actualTool}
                        </span>
                      </td>
                      <td>{r.latency}ms</td>
                      <td>
                        <span className={`status ${r.passed ? "status-pass" : "status-fail"}`}>
                          {r.passed ? "✓ Pass" : "✗ Fail"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="timestamp">
            Last run: {new Date(data.timestamp).toLocaleString()}
          </div>
        </>
      )}
    </div>
  );
}

